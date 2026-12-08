import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { DEFAULT_NUMBER_FORMAT, type SupportedDateFormat, type SupportedNumberFormat } from "../domain/localisation-formats";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;
export class LocalisationSettingsError extends Error {
  constructor(readonly reason: "ACTOR_UNAVAILABLE" | "SETTINGS_NOT_FOUND" | "VERSION_CONFLICT" | "IDEMPOTENCY_REUSED" | "CONCURRENT_REQUEST") {
    super(reason);
    this.name = "LocalisationSettingsError";
  }
}

function storedNumberFormat(value: unknown): SupportedNumberFormat {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const format = (value as Record<string, Prisma.JsonValue>).numberFormat;
    if (format === "en-BD" || format === "en-IN" || format === "de-DE") return format;
  }
  return DEFAULT_NUMBER_FORMAT;
}

export async function getLocalisationSettings() {
  const settings = await getDatabase().businessSettings.findUnique({
    where: { id: 1 },
    select: { dateFormat: true, settingsJson: true, version: true },
  });
  if (!settings) return null;
  return {
    dateFormat: settings.dateFormat,
    numberFormat: storedNumberFormat(settings.settingsJson),
    currencyCode: "BDT" as const,
    timezone: "Asia/Dhaka" as const,
    version: settings.version,
    availableDateFormats: ["DD MMM YYYY, hh:mm A", "DD MMM YYYY", "DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"],
    availableNumberFormats: ["en-BD", "en-IN", "de-DE"],
  };
}

export async function updateLocalisationSettings(
  input: { version: number; dateFormat: SupportedDateFormat; numberFormat: SupportedNumberFormat },
  actorPublicId: string,
  clientKey: string,
) {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new LocalisationSettingsError("ACTOR_UNAVAILABLE");
  const routeKey = "PATCH:/api/v1/settings/localisation";
  const idempotencyKey = createHash("sha256").update(`${actor.id}:${routeKey}:${clientKey}`).digest("hex");
  const requestHash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestHash !== requestHash) throw new LocalisationSettingsError("IDEMPOTENCY_REUSED");
    return { data: existing.responseJson, status: existing.responseStatus, replayed: true };
  }
  try {
    return await db.$transaction(async (tx) => {
      const now = new Date();
      const replay = await tx.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > now) {
        if (replay.requestHash !== requestHash) throw new LocalisationSettingsError("IDEMPOTENCY_REUSED");
        return { data: replay.responseJson, status: replay.responseStatus, replayed: true };
      }
      if (replay) await tx.idempotencyRecord.delete({ where: { id: replay.id } });
      const current = await tx.businessSettings.findUnique({ where: { id: 1 } });
      if (!current) throw new LocalisationSettingsError("SETTINGS_NOT_FOUND");
      if (current.version !== input.version) throw new LocalisationSettingsError("VERSION_CONFLICT");
      const currentSettings = typeof current.settingsJson === "object" && current.settingsJson !== null && !Array.isArray(current.settingsJson)
        ? current.settingsJson as Prisma.JsonObject
        : {};
      const nextSettings = { ...currentSettings, numberFormat: input.numberFormat };
      const changed = await tx.businessSettings.updateMany({
        where: { id: 1, version: input.version },
        data: { dateFormat: input.dateFormat, settingsJson: nextSettings, version: { increment: 1 } },
      });
      if (changed.count !== 1) throw new LocalisationSettingsError("VERSION_CONFLICT");
      const currentNumberFormat = storedNumberFormat(current.settingsJson);
      const localisation = {
        dateFormat: input.dateFormat,
        numberFormat: input.numberFormat,
        currencyCode: current.currencyCode,
        timezone: current.timezone,
        version: input.version + 1,
      };
      await tx.activityLog.create({ data: {
        publicId: createPublicId(), actorUserId: actor.id, action: "updated", module: "settings", recordType: "localisation_settings", recordId: BigInt(current.id),
        beforeJson: { dateFormat: current.dateFormat, numberFormat: currentNumberFormat, version: current.version } as unknown as Prisma.InputJsonValue,
        afterJson: localisation as unknown as Prisma.InputJsonValue,
      } });
      const responseJson = { localisation };
      await tx.idempotencyRecord.create({ data: {
        idempotencyKey, userId: actor.id, httpMethod: "PATCH", routeKey, requestHash,
        responseStatus: 200, responseJson: responseJson as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
      } });
      return { data: responseJson, status: 200, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const replay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey } });
      if (replay && replay.expiresAt > new Date()) {
        if (replay.requestHash !== requestHash) throw new LocalisationSettingsError("IDEMPOTENCY_REUSED");
        return { data: replay.responseJson, status: replay.responseStatus, replayed: true };
      }
      throw new LocalisationSettingsError("CONCURRENT_REQUEST");
    }
    throw error;
  }
}

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
