import "server-only";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { createSessionToken, hashSessionToken } from "../domain/session-token";
import { hashPassword, verifyPassword } from "../domain/password";

const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;
const userAccessInclude = {
  role: { include: { permissions: { include: { permission: true } } } },
  primaryStore: true,
  storeAssignments: { include: { store: true } },
} satisfies Prisma.UserInclude;
type UserWithAccess = Prisma.UserGetPayload<{ include: typeof userAccessInclude }>;

export interface AuthenticatedUser {
  id: string;
  name: string;
  role: { id: string; name: string };
  assignedStores: Array<{ id: string; name: string; isPrimary: boolean }>;
  permissions: string[];
  mustChangePassword: boolean;
}

export class AuthenticationError extends Error {
  constructor() {
    super("The supplied credentials are invalid or the account is inactive.");
    this.name = "AuthenticationError";
  }
}

export class PasswordChangeError extends Error {
  constructor(readonly reason: "INVALID_CURRENT_PASSWORD" | "PASSWORD_UNCHANGED" | "USER_UNAVAILABLE" | "CONCURRENT_UPDATE") {
    super(reason);
    this.name = "PasswordChangeError";
  }
}

const dummyPasswordHash = hashPassword(randomBytes(32).toString("hex"));

export async function loginUser(usernameOrEmail: string, password: string): Promise<{
  user: AuthenticatedUser;
  sessionToken: string;
  expiresAt: Date;
}> {
  const db = getDatabase();
  const identifier = usernameOrEmail.trim();
  const normalizedEmail = identifier.toLowerCase();
  const user = await db.user.findFirst({
    where: {
      status: "active",
      OR: [{ username: identifier }, { email: normalizedEmail }],
    },
    include: userAccessInclude,
  });

  const validPassword = await verifyPassword(password, user?.passwordHash ?? await dummyPasswordHash);
  if (!user || !validPassword) throw new AuthenticationError();

  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_DURATION_MS);
  const { token, tokenHash } = createSessionToken();
  await db.$transaction(async (transaction) => {
    const activeUser = await transaction.user.updateMany({
      where: { id: user.id, status: "active" },
      data: { lastLoginAt: now },
    });
    if (activeUser.count !== 1) throw new AuthenticationError();

    await transaction.userSession.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });
  });

  return { user: toAuthenticatedUser(user), sessionToken: token, expiresAt };
}

export async function changePassword(
  userPublicId: string,
  currentPassword: string,
  newPassword: string,
  currentSessionToken: string,
): Promise<void> {
  const db = getDatabase();
  const user = await db.user.findUnique({ where: { publicId: userPublicId } });
  if (!user || user.status !== "active") throw new PasswordChangeError("USER_UNAVAILABLE");
  if (!await verifyPassword(currentPassword, user.passwordHash)) {
    throw new PasswordChangeError("INVALID_CURRENT_PASSWORD");
  }
  if (await verifyPassword(newPassword, user.passwordHash)) {
    throw new PasswordChangeError("PASSWORD_UNCHANGED");
  }

  const newPasswordHash = await hashPassword(newPassword);
  const tokenHash = hashSessionToken(currentSessionToken);
  await db.$transaction(async (transaction) => {
    const updated = await transaction.user.updateMany({
      where: { id: user.id, version: user.version, status: "active" },
      data: {
        passwordHash: newPasswordHash,
        mustChangePassword: false,
        version: { increment: 1 },
      },
    });
    if (updated.count !== 1) throw new PasswordChangeError("CONCURRENT_UPDATE");

    await transaction.userSession.updateMany({
      where: { userId: user.id, tokenHash: { not: tokenHash }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  });
}

export async function getSessionUser(token: string | undefined): Promise<AuthenticatedUser | null> {
  if (!token || token.length > 128) return null;
  const db = getDatabase();
  const session = await db.userSession.findFirst({
    where: {
      tokenHash: hashSessionToken(token),
      revokedAt: null,
      expiresAt: { gt: new Date() },
      user: { status: "active" },
    },
    include: { user: { include: userAccessInclude } },
  });
  return session ? toAuthenticatedUser(session.user) : null;
}

export async function revokeSession(token: string | undefined): Promise<void> {
  if (!token || token.length > 128) return;
  const db = getDatabase();
  await db.userSession.updateMany({
    where: { tokenHash: hashSessionToken(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

function toAuthenticatedUser(user: UserWithAccess): AuthenticatedUser {
  const permissions = [...new Set(user.role.permissions.map(({ permission }) => permission.code))].sort();
  const assignedStores = user.storeAssignments.map(({ store, isPrimary }) => ({
    id: store.publicId,
    name: store.name,
    isPrimary: isPrimary || user.primaryStoreId === store.id,
  }));

  return {
    id: user.publicId,
    name: user.name,
    role: { id: user.role.publicId, name: user.role.name },
    assignedStores,
    permissions,
    mustChangePassword: user.mustChangePassword,
  };
}
