import "server-only";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { getDatabase } from "@/backend/shared/infrastructure/database";

const TTL = 48 * 60 * 60 * 1000;
type Settings = Record<string, string | number | boolean | null>;
export type CourierSettingsInput = { code: string; name: string; status: "active" | "inactive"; settings: Settings; credentials?: Record<string, string>; clearCredentials?: boolean };
export class CourierSettingsError extends Error {
  constructor(readonly reason: "INVALID_CODE" | "DUPLICATE_CODE" | "NOT_FOUND" | "VERSION_CONFLICT" | "IDEMPOTENCY_REUSED" | "CONCURRENT_REQUEST" | "CREDENTIAL_KEY_MISSING") { super(reason); this.name = "CourierSettingsError"; }
}

function encryptionKey() {
  const value = process.env.COURIER_CREDENTIALS_KEY;
  if (!value || !/^[a-fA-F0-9]{64}$/.test(value)) throw new CourierSettingsError("CREDENTIAL_KEY_MISSING");
  return Buffer.from(value, "hex");
}
function encryptCredentials(credentials: Record<string, string>) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(credentials), "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${ciphertext.toString("base64url")}`;
}
function serialize(provider: { publicId: string; code: string; name: string; status: string; configurationJson: Prisma.JsonValue; version: number; createdAt: Date; updatedAt: Date | null }) {
  const stored = provider.configurationJson && typeof provider.configurationJson === "object" && !Array.isArray(provider.configurationJson) ? provider.configurationJson as Record<string, Prisma.JsonValue> : {};
  const settings = stored.settings && typeof stored.settings === "object" && !Array.isArray(stored.settings) ? stored.settings : {};
  return { id: provider.publicId, code: provider.code, name: provider.name, status: provider.status, settings, hasCredentials: typeof stored.credentialCiphertext === "string", version: provider.version, createdAt: provider.createdAt, updatedAt: provider.updatedAt };
}
function providerJson(settings: Settings, ciphertext?: string | null): Prisma.InputJsonValue {
  return { settings, ...(ciphertext ? { credentialCiphertext: ciphertext } : {}) } as Prisma.InputJsonValue;
}
function idemId(actorId: bigint, method: string, path: string, key: string) { return createHash("sha256").update(`${actorId}:${method}:${path}:${key}`).digest("hex"); }
async function replay(tx: Prisma.TransactionClient, idempotencyKey: string, requestHash: string) {
  const row = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey } });
  if (!row) return null;
  if (row.expiresAt > new Date()) {
    if (row.requestHash !== requestHash) throw new CourierSettingsError("IDEMPOTENCY_REUSED");
    return { data: row.responseJson, status: row.responseStatus, replayed: true };
  }
  await tx.idempotencyRecord.delete({ where: { id: row.id } }); return null;
}
async function saveIdempotency(tx: Prisma.TransactionClient, idempotencyKey: string, actorId: bigint, method: string, path: string, requestHash: string, result: { data: unknown; status: number }) {
  await tx.idempotencyRecord.create({ data: { idempotencyKey, userId: actorId, httpMethod: method, routeKey: path, requestHash, responseStatus: result.status, responseJson: result.data as Prisma.InputJsonValue, expiresAt: new Date(Date.now() + TTL) } });
}

export async function listCourierProviders() {
  const rows = await getDatabase().courierProvider.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }] });
  return rows.map(serialize);
}

export async function createCourierProvider(input: CourierSettingsInput, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new CourierSettingsError("NOT_FOUND");
  if (!/^[a-z][a-z0-9_-]{1,39}$/.test(input.code)) throw new CourierSettingsError("INVALID_CODE");
  const path = "POST:/api/v1/settings/couriers", key = idemId(actor.id, "POST", path, clientKey), hash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  const encrypted = input.credentials && Object.keys(input.credentials).length ? encryptCredentials(input.credentials) : null;
  try {
    return await db.$transaction(async tx => {
      const previous = await replay(tx, key, hash); if (previous) return previous;
      if (await tx.courierProvider.findUnique({ where: { code: input.code } })) throw new CourierSettingsError("DUPLICATE_CODE");
      const row = await tx.courierProvider.create({ data: { publicId: createPublicId(), code: input.code, name: input.name, status: input.status, configurationJson: providerJson(input.settings, encrypted) } });
      const data = serialize(row);
      await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "courier_provider_created", module: "settings", recordType: "courier_provider", recordId: row.id, afterJson: { code: row.code, name: row.name, status: row.status, settings: input.settings, credentialsConfigured: !!encrypted } } });
      await saveIdempotency(tx, key, actor.id, "POST", path, hash, { data, status: 201 });
      return { data, status: 201, replayed: false };
    }, { maxWait: 10000, timeout: 30000 });
  } catch (error) { if (isUnique(error)) throw new CourierSettingsError("DUPLICATE_CODE"); throw error; }
}

export async function updateCourierProvider(providerPublicId: string, input: CourierSettingsInput & { version: number }, actorPublicId: string, clientKey: string) {
  const db = getDatabase(), actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new CourierSettingsError("NOT_FOUND");
  const path = `PATCH:/api/v1/settings/couriers/${providerPublicId}`, key = idemId(actor.id, "PATCH", path, clientKey), hash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  const encrypted = input.credentials && Object.keys(input.credentials).length ? encryptCredentials(input.credentials) : undefined;
  try {
    return await db.$transaction(async tx => {
    const previous = await replay(tx, key, hash); if (previous) return previous;
    const current = await tx.courierProvider.findUnique({ where: { publicId: providerPublicId } });
    if (!current) throw new CourierSettingsError("NOT_FOUND");
    if (current.version !== input.version) throw new CourierSettingsError("VERSION_CONFLICT");
    if (!/^[a-z][a-z0-9_-]{1,39}$/.test(input.code)) throw new CourierSettingsError("INVALID_CODE");
    const existingConfig = current.configurationJson && typeof current.configurationJson === "object" && !Array.isArray(current.configurationJson) ? current.configurationJson as Record<string, Prisma.JsonValue> : {};
    const oldCipher = typeof existingConfig.credentialCiphertext === "string" ? existingConfig.credentialCiphertext : null;
    const ciphertext = encrypted ?? (input.clearCredentials ? null : oldCipher);
    const changed = await tx.courierProvider.updateMany({ where: { id: current.id, version: input.version }, data: { code: input.code, name: input.name, status: input.status, configurationJson: providerJson(input.settings, ciphertext), version: { increment: 1 } } });
    if (changed.count !== 1) throw new CourierSettingsError("VERSION_CONFLICT");
    const row = await tx.courierProvider.findUniqueOrThrow({ where: { id: current.id } }), data = serialize(row);
    await tx.activityLog.create({ data: { publicId: createPublicId(), actorUserId: actor.id, action: "courier_provider_updated", module: "settings", recordType: "courier_provider", recordId: row.id, beforeJson: { code: current.code, name: current.name, status: current.status, version: current.version }, afterJson: { code: row.code, name: row.name, status: row.status, version: row.version, settings: input.settings, credentialsConfigured: !!ciphertext } } });
    await saveIdempotency(tx, key, actor.id, "PATCH", path, hash, { data, status: 200 });
    return { data, status: 200, replayed: false };
    }, { maxWait: 10000, timeout: 30000 });
  } catch (error) { if (isUnique(error)) throw new CourierSettingsError("DUPLICATE_CODE"); throw error; }
}

export async function getCourierWebhookInfo(providerPublicId: string, requestUrl: string) {
  const db = getDatabase(), provider = await db.courierProvider.findUnique({ where: { publicId: providerPublicId }, select: { id: true, code: true } });
  if (!provider) throw new CourierSettingsError("NOT_FOUND");
  const recent = await db.courierConsignmentEvent.findMany({ where: { providerId: provider.id }, orderBy: { receivedAt: "desc" }, take: 10, select: { eventType: true, processingStatus: true, receivedAt: true } });
  const url = new URL(`/api/v1/webhooks/couriers/${encodeURIComponent(provider.code)}`, requestUrl);
  return { providerCode: provider.code, webhookUrl: url.toString(), recentEvents: recent };
}

export async function testCourierConnection(providerPublicId: string) {
  const provider = await getDatabase().courierProvider.findUnique({ where: { publicId: providerPublicId }, select: { publicId: true, code: true, status: true } });
  if (!provider) throw new CourierSettingsError("NOT_FOUND");
  // No courier adapter is registered yet. Never report a successful test without contacting the provider.
  return { providerId: provider.publicId, providerCode: provider.code, tested: false, successful: false, reason: "No provider connection adapter is configured." };
}
function isUnique(error: unknown): boolean { return typeof error === "object" && error !== null && "code" in error && error.code === "P2002"; }
