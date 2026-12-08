import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { getDatabase } from "@/backend/shared/infrastructure/database";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;

export interface UpdateBusinessSettingsCommand {
  version: number;
  businessName: string;
  legalName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  logoMediaId: string | null;
}

export class BusinessSettingsError extends Error {
  constructor(readonly reason: "ACTOR_UNAVAILABLE" | "SETTINGS_NOT_FOUND" | "LOGO_NOT_FOUND" | "VERSION_CONFLICT" | "IDEMPOTENCY_REUSED" | "CONCURRENT_REQUEST") {
    super(reason);
    this.name = "BusinessSettingsError";
  }
}

export async function getBusinessSettings() {
  const settings = await getDatabase().businessSettings.findUnique({
    where: { id: 1 },
    select: {
      id: true,
      businessName: true,
      legalName: true,
      phone: true,
      email: true,
      address: true,
      currencyCode: true,
      timezone: true,
      dateFormat: true,
      version: true,
      logoMedia: { select: { publicId: true } },
    },
  });
  if (!settings) return null;
  return {
    businessName: settings.businessName,
    legalName: settings.legalName,
    phone: settings.phone,
    email: settings.email,
    address: settings.address,
    logoMediaId: settings.logoMedia?.publicId ?? null,
    currencyCode: settings.currencyCode,
    timezone: settings.timezone,
    dateFormat: settings.dateFormat,
    version: settings.version,
  };
}

export async function updateBusinessSettings(input: UpdateBusinessSettingsCommand, actorPublicId: string, clientKey: string) {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new BusinessSettingsError("ACTOR_UNAVAILABLE");
  const routeKey = "PATCH:/api/v1/settings/business";
  const idempotencyKey = createHash("sha256").update(`${actor.id}:${routeKey}:${clientKey}`).digest("hex");
  const requestHash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  const currentRecord = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
  if (currentRecord && currentRecord.expiresAt > new Date()) {
    if (currentRecord.requestHash !== requestHash) throw new BusinessSettingsError("IDEMPOTENCY_REUSED");
    return { data: currentRecord.responseJson, status: currentRecord.responseStatus, replayed: true };
  }

  try {
    return await db.$transaction(async (tx) => {
      const now = new Date();
      const replay = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > now) {
        if (replay.requestHash !== requestHash) throw new BusinessSettingsError("IDEMPOTENCY_REUSED");
        return { data: replay.responseJson, status: replay.responseStatus, replayed: true };
      }
      if (replay) await tx.idempotencyRecord.delete({ where: { id: replay.id } });

      const current = await tx.businessSettings.findUnique({ where: { id: 1 } });
      if (!current) throw new BusinessSettingsError("SETTINGS_NOT_FOUND");
      if (current.version !== input.version) throw new BusinessSettingsError("VERSION_CONFLICT");
      const previousLogo = current.logoMediaId === null
        ? null
        : await tx.mediaFile.findUnique({ where: { id: current.logoMediaId }, select: { publicId: true } });
      let logoMediaId: bigint | null = null;
      if (input.logoMediaId) {
        const logo = await tx.mediaFile.findUnique({ where: { publicId: input.logoMediaId }, select: { id: true } });
        if (!logo) throw new BusinessSettingsError("LOGO_NOT_FOUND");
        logoMediaId = logo.id;
      }
      const changed = await tx.businessSettings.updateMany({
        where: { id: 1, version: input.version },
        data: {
          businessName: input.businessName,
          legalName: input.legalName,
          phone: input.phone,
          email: input.email,
          address: input.address,
          logoMediaId,
          version: { increment: 1 },
        },
      });
      if (changed.count !== 1) throw new BusinessSettingsError("VERSION_CONFLICT");
      const updated = {
        businessName: input.businessName,
        legalName: input.legalName,
        phone: input.phone,
        email: input.email,
        address: input.address,
        logoMediaId: input.logoMediaId,
        currencyCode: current.currencyCode,
        timezone: current.timezone,
        dateFormat: current.dateFormat,
        version: input.version + 1,
      };
      await tx.activityLog.create({ data: {
        publicId: createPublicId(),
        actorUserId: actor.id,
        action: "updated",
        module: "settings",
        recordType: "business_settings",
        recordId: BigInt(current.id),
        beforeJson: {
          businessName: current.businessName,
          legalName: current.legalName,
          phone: current.phone,
          email: current.email,
          address: current.address,
          logoMediaId: previousLogo?.publicId ?? null,
          version: current.version,
        } as unknown as Prisma.InputJsonValue,
        afterJson: updated as unknown as Prisma.InputJsonValue,
      } });
      const responseJson = { business: updated };
      await tx.idempotencyRecord.create({ data: {
        idempotencyKey,
        userId: actor.id,
        httpMethod: "PATCH",
        routeKey,
        requestHash,
        responseStatus: 200,
        responseJson: responseJson as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
      } });
      return { data: responseJson, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const concurrentReplay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (concurrentReplay && concurrentReplay.expiresAt > new Date()) {
        if (concurrentReplay.requestHash !== requestHash) throw new BusinessSettingsError("IDEMPOTENCY_REUSED");
        return { data: concurrentReplay.responseJson, status: concurrentReplay.responseStatus, replayed: true };
      }
      throw new BusinessSettingsError("CONCURRENT_REQUEST");
    }
    throw error;
  }
}

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
