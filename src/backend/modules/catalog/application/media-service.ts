import "server-only";
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { ApiHttpError } from "@/backend/shared/transport/api-handler";

const MAX_BYTES = 5 * 1024 * 1024;
const TTL = 48 * 60 * 60 * 1000;
const storageRoot = () => path.resolve(/* turbopackIgnore: true */ process.env.MEDIA_STORAGE_DIR || path.join(process.cwd(), ".data", "media"));
const keyFor = (actorId: bigint, route: string, clientKey: string) => createHash("sha256").update(`${actorId}:${route}:${clientKey}`).digest("hex");
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const safeName = (name: string) => path.basename(name.replace(/[\\/]/g, "_")).replace(/[^A-Za-z0-9._-]/g, "_").slice(-180) || "image";

function detectImage(bytes: Uint8Array): { mimeType: string; extension: string } | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mimeType: "image/jpeg", extension: "jpg" };
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return { mimeType: "image/png", extension: "png" };
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return { mimeType: "image/webp", extension: "webp" };
  return null;
}
function json(value: unknown) { return JSON.parse(JSON.stringify(value, (_key, item) => typeof item === "bigint" ? item.toString() : item)) as Prisma.InputJsonValue; }

export async function uploadMedia(input: { fileName: string; bytes: Uint8Array; claimedType: string }, actorPublicId: string, clientKey: string) {
  if (input.bytes.byteLength < 1 || input.bytes.byteLength > MAX_BYTES) throw new ApiHttpError(413, "FILE_TOO_LARGE", "Images must be smaller than 5 MB.");
  const detected = detectImage(input.bytes);
  if (!detected || !["image/jpeg", "image/png", "image/webp"].includes(input.claimedType.toLowerCase())) throw new ApiHttpError(422, "INVALID_IMAGE", "Upload a valid JPG, PNG, or WebP image.");
  if (detected.mimeType !== input.claimedType.toLowerCase()) throw new ApiHttpError(422, "INVALID_IMAGE", "The file content does not match its image type.");
  const db = getDatabase(); const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
  const fileName = safeName(input.fileName), routeKey = "/api/v1/media", idempotencyKey = keyFor(actor.id, routeKey, clientKey);
  const requestHash = createHash("sha256").update(canonicalJson({ fileName, mimeType: detected.mimeType, checksum: sha(input.bytes) })).digest("hex");
  const publicId = createPublicId(), storagePath = `${publicId}.${detected.extension}`, root = storageRoot(), absolutePath = path.join(/* turbopackIgnore: true */ root, storagePath);
  await mkdir(root, { recursive: true }); await writeFile(absolutePath, input.bytes, { flag: "wx", mode: 0o600 });
  try {
    const result = await db.$transaction(async (tx) => {
      const replay = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay) {
        if (replay.expiresAt > new Date()) {
          if (replay.requestHash !== requestHash) throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This idempotency key was already used for another request.");
          return { data: replay.responseJson, status: replay.responseStatus, replayed: true };
        }
        await tx.idempotencyRecord.delete({ where: { idempotencyKey } });
      }
      const media = await tx.mediaFile.create({ data: { publicId, storageDisk: "local", storagePath, originalFilename: fileName, mimeType: detected.mimeType, sizeBytes: BigInt(input.bytes.byteLength), checksumSha256: sha(input.bytes), uploadedById: actor.id }, select: { publicId: true, originalFilename: true, mimeType: true, sizeBytes: true } });
      const response = { id: media.publicId, fileName: media.originalFilename, mimeType: media.mimeType, sizeBytes: Number(media.sizeBytes), url: `/api/v1/media/${media.publicId}/content` };
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "uploaded", module: "catalog", recordType: "media_file", recordId: await tx.mediaFile.findUniqueOrThrow({ where: { publicId }, select: { id: true } }).then((row) => row.id), afterJson: json(response) } });
      await tx.idempotencyRecord.create({ data: { idempotencyKey, userId: actor.id, httpMethod: "POST", routeKey, requestHash, responseStatus: 201, responseJson: json(response), expiresAt: new Date(Date.now() + TTL) } });
      return { data: response, status: 201, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
    if (result.replayed) await unlink(absolutePath).catch(() => undefined);
    return result;
  } catch (error) { await unlink(absolutePath).catch(() => undefined); throw error; }
}

export async function getMedia(mediaPublicId: string) {
  const media = await getDatabase().mediaFile.findUnique({ where: { publicId: mediaPublicId }, select: { publicId: true, originalFilename: true, mimeType: true, sizeBytes: true, createdAt: true } });
  if (!media) throw new ApiHttpError(404, "NOT_FOUND", "The media file was not found.");
  return { id: media.publicId, fileName: media.originalFilename, mimeType: media.mimeType, sizeBytes: Number(media.sizeBytes), createdAt: media.createdAt.toISOString(), url: `/api/v1/media/${media.publicId}/content` };
}

export async function readMediaContent(mediaPublicId: string) {
  const media = await getDatabase().mediaFile.findUnique({ where: { publicId: mediaPublicId }, select: { storagePath: true, mimeType: true, originalFilename: true } });
  if (!media) throw new ApiHttpError(404, "NOT_FOUND", "The media file was not found.");
  const root = storageRoot(), absolute = path.resolve(root, media.storagePath);
  if (!absolute.startsWith(`${root}${path.sep}`)) throw new ApiHttpError(404, "NOT_FOUND", "The media file was not found.");
  try { const bytes = await readFile(/* turbopackIgnore: true */ absolute); return new Response(bytes, { headers: { "Content-Type": media.mimeType, "Content-Length": String(bytes.byteLength), "Content-Disposition": `inline; filename="${safeName(media.originalFilename)}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600" } }); }
  catch { throw new ApiHttpError(404, "FILE_UNAVAILABLE", "The media file is unavailable."); }
}

export async function deleteMedia(mediaPublicId: string, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new ApiHttpError(401, "UNAUTHENTICATED", "Sign in to continue.");
  const routeKey = `/api/v1/media/${mediaPublicId}`, idempotencyKey = keyFor(actor.id, `DELETE:${routeKey}`, clientKey), requestHash = createHash("sha256").update(canonicalJson({ mediaPublicId })).digest("hex");
  const result = await db.$transaction(async (tx) => {
    const replay = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey } });
    if (replay) { if (replay.expiresAt > new Date()) { if (replay.requestHash !== requestHash) throw new ApiHttpError(409, "IDEMPOTENCY_KEY_REUSED", "This idempotency key was already used for another request."); return { data: replay.responseJson, status: replay.responseStatus, replayed: true }; } await tx.idempotencyRecord.delete({ where: { idempotencyKey } }); }
    const media = await tx.mediaFile.findUnique({ where: { publicId: mediaPublicId }, select: { id: true, storagePath: true, _count: { select: { businessLogos: true, primaryProducts: true, galleryImages: true, variantImages: true } } } });
    if (!media) throw new ApiHttpError(404, "NOT_FOUND", "The media file was not found.");
    if (Object.values(media._count).some((count) => count > 0)) throw new ApiHttpError(409, "MEDIA_IN_USE", "This image is still referenced and cannot be deleted.");
    await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "deleted", module: "catalog", recordType: "media_file", recordId: media.id, beforeJson: json({ id: mediaPublicId }) } });
    await tx.mediaFile.delete({ where: { id: media.id } }); const response = { deleted: true, id: mediaPublicId };
    await tx.idempotencyRecord.create({ data: { idempotencyKey, userId: actor.id, httpMethod: "DELETE", routeKey, requestHash, responseStatus: 200, responseJson: json(response), expiresAt: new Date(Date.now() + TTL) } });
    return { data: response, status: 200, replayed: false, storagePath: media.storagePath };
  }, { maxWait: 10_000, timeout: 30_000 });
  if (!result.replayed && "storagePath" in result && typeof result.storagePath === "string") await unlink(path.join(/* turbopackIgnore: true */ storageRoot(), result.storagePath)).catch(() => undefined);
  return { data: result.data, status: result.status, replayed: result.replayed };
}

export function validateExternalImageUrl(raw: string) {
  let url: URL; try { url = new URL(raw); } catch { throw new ApiHttpError(422, "INVALID_IMAGE_URL", "Enter a valid image URL."); }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const ip = isIP(host) === 4;
  const privateV4 = ip && (() => { const [a, b] = host.split(".").map(Number); return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 168)) || (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0) || a >= 224; })();
  const ipLiteral = isIP(host) !== 0;
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || privateV4 || (ipLiteral && isIP(host) === 6)) throw new ApiHttpError(422, "INVALID_IMAGE_URL", "Use a public HTTP(S) image URL without credentials or local network hosts.");
  return url.toString();
}
