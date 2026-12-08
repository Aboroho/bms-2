import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { hashPassword } from "../domain/password";

const IDEMPOTENCY_TTL_MS = 48 * 60 * 60 * 1000;

export interface CreateUserCommand {
  name: string;
  username?: string;
  email?: string;
  phone?: string;
  rolePublicId: string;
  assignedStorePublicIds: string[];
  primaryStorePublicId: string;
  employeePublicId?: string;
  status: "active" | "inactive";
  temporaryPassword: string;
}

export interface CreatedUserDto {
  id: string;
  name: string;
  username: string | null;
  email: string | null;
  phone: string | null;
  role: { id: string; name: string };
  assignedStores: Array<{ id: string; name: string; isPrimary: boolean }>;
  status: "active" | "inactive";
  mustChangePassword: boolean;
  version: number;
}

export class UserCreationError extends Error {
  constructor(readonly reason: "IDEMPOTENCY_REUSED" | "ROLE_NOT_FOUND" | "STORE_NOT_FOUND" | "PRIMARY_STORE_NOT_ASSIGNED" | "EMPLOYEE_UNAVAILABLE" | "IDENTIFIER_CONFLICT" | "ACTOR_UNAVAILABLE" | "CONCURRENT_REQUEST") {
    super(reason);
    this.name = "UserCreationError";
  }
}

export async function createUser(
  input: CreateUserCommand,
  actorPublicId: string,
  clientIdempotencyKey: string,
): Promise<{ user: CreatedUserDto; status: number; replayed: boolean }> {
  const db = getDatabase();
  const actor = await db.user.findUnique({ where: { publicId: actorPublicId }, select: { id: true, status: true } });
  if (!actor || actor.status !== "active") throw new UserCreationError("ACTOR_UNAVAILABLE");

  const routeKey = "POST:/api/v1/admin/users";
  const storedKey = createHash("sha256").update(`${actor.id}:${routeKey}:${clientIdempotencyKey}`).digest("hex");
  const requestHash = createHash("sha256").update(canonicalJson(input)).digest("hex");
  const existing = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: storedKey } });
  if (existing && existing.expiresAt > new Date()) {
    if (existing.requestHash !== requestHash) throw new UserCreationError("IDEMPOTENCY_REUSED");
    return {
      user: existing.responseJson as unknown as CreatedUserDto,
      status: existing.responseStatus,
      replayed: true,
    };
  }

  const passwordHash = await hashPassword(input.temporaryPassword);
  const now = new Date();

  try {
    return await db.$transaction(async (transaction) => {
      const replay = await transaction.idempotencyRecord.findUnique({ where: { idempotencyKey: storedKey } });
      if (replay && replay.expiresAt > now) {
        if (replay.requestHash !== requestHash) throw new UserCreationError("IDEMPOTENCY_REUSED");
        return { user: replay.responseJson as unknown as CreatedUserDto, status: replay.responseStatus, replayed: true };
      }
      if (replay) await transaction.idempotencyRecord.delete({ where: { id: replay.id } });

      const role = await transaction.role.findUnique({ where: { publicId: input.rolePublicId }, select: { id: true, publicId: true, name: true } });
      if (!role) throw new UserCreationError("ROLE_NOT_FOUND");
      const stores = await transaction.store.findMany({
        where: { publicId: { in: input.assignedStorePublicIds } },
        select: { id: true, publicId: true, name: true },
      });
      if (stores.length !== input.assignedStorePublicIds.length) throw new UserCreationError("STORE_NOT_FOUND");
      const primaryStore = stores.find(({ publicId }) => publicId === input.primaryStorePublicId);
      if (!primaryStore) throw new UserCreationError("PRIMARY_STORE_NOT_ASSIGNED");

      if (input.employeePublicId) {
        const employee = await transaction.employee.findUnique({
          where: { publicId: input.employeePublicId },
          select: { id: true, userId: true },
        });
        if (!employee || employee.userId !== null) throw new UserCreationError("EMPLOYEE_UNAVAILABLE");
      }

      const identifierConditions: Prisma.UserWhereInput[] = [];
      if (input.username) identifierConditions.push({ username: input.username });
      if (input.email) identifierConditions.push({ email: input.email });
      const duplicate = await transaction.user.findFirst({ where: { OR: identifierConditions }, select: { id: true } });
      if (duplicate) throw new UserCreationError("IDENTIFIER_CONFLICT");

      const created = await transaction.user.create({
        data: {
          publicId: createPublicId(),
          name: input.name,
          username: input.username,
          email: input.email,
          phone: input.phone,
          passwordHash,
          mustChangePassword: true,
          roleId: role.id,
          primaryStoreId: primaryStore.id,
          status: input.status,
          createdById: actor.id,
          storeAssignments: {
            create: stores.map((store) => ({ storeId: store.id, isPrimary: store.id === primaryStore.id })),
          },
        },
        select: {
          id: true,
          publicId: true,
          name: true,
          username: true,
          email: true,
          phone: true,
          status: true,
          mustChangePassword: true,
          version: true,
          role: { select: { publicId: true, name: true } },
          storeAssignments: { select: { isPrimary: true, store: { select: { publicId: true, name: true } } } },
        },
      });

      if (input.employeePublicId) {
        const linked = await transaction.employee.updateMany({
          where: { publicId: input.employeePublicId, userId: null },
          data: { userId: created.id, updatedById: actor.id },
        });
        if (linked.count !== 1) throw new UserCreationError("EMPLOYEE_UNAVAILABLE");
      }

      const userDto: CreatedUserDto = {
        id: created.publicId,
        name: created.name,
        username: created.username,
        email: created.email,
        phone: created.phone,
        role: { id: created.role.publicId, name: created.role.name },
        assignedStores: created.storeAssignments.map(({ isPrimary, store }) => ({
          id: store.publicId,
          name: store.name,
          isPrimary,
        })),
        status: created.status,
        mustChangePassword: created.mustChangePassword,
        version: created.version,
      };

      await transaction.activityLog.create({
        data: {
          publicId: createPublicId(),
          actorUserId: actor.id,
          action: "created",
          module: "users",
          recordType: "user",
          recordId: created.id,
          afterJson: userDto as unknown as Prisma.InputJsonValue,
        },
      });
      await transaction.idempotencyRecord.create({
        data: {
          idempotencyKey: storedKey,
          userId: actor.id,
          httpMethod: "POST",
          routeKey,
          requestHash,
          responseStatus: 201,
          responseJson: userDto as unknown as Prisma.InputJsonValue,
          expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
        },
      });

      return { user: userDto, status: 201, replayed: false };
    }, { maxWait: 10_000, timeout: 30_000 });
  } catch (error) {
    if (isUniqueConflict(error)) {
      const concurrentReplay = await db.idempotencyRecord.findUnique({ where: { idempotencyKey: storedKey } });
      if (concurrentReplay && concurrentReplay.expiresAt > new Date()) {
        if (concurrentReplay.requestHash !== requestHash) throw new UserCreationError("IDEMPOTENCY_REUSED");
        return {
          user: concurrentReplay.responseJson as unknown as CreatedUserDto,
          status: concurrentReplay.responseStatus,
          replayed: true,
        };
      }
      throw new UserCreationError("CONCURRENT_REQUEST");
    }
    throw error;
  }
}

function isUniqueConflict(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
