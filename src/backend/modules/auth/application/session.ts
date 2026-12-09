import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "@/backend/infrastructure-database";
import { forbidden, unauthorized } from "@/backend/shared/errors";

const COOKIE_NAME = "bms_session";
const SESSION_DAYS = 7;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  await db.userSession.create({ data: { userId, tokenHash: hash(token), expiresAt } });
  (await cookies()).set(COOKIE_NAME, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", expires: expiresAt });
}
export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (token) await db.userSession.deleteMany({ where: { tokenHash: hash(token) } });
  jar.delete(COOKIE_NAME);
}
export async function currentUser() {
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;
  const session = await db.userSession.findUnique({
    where: { tokenHash: hash(token) },
    include: { user: { include: { role: true, stores: { include: { store: true } } } } },
  });
  if (!session || session.expiresAt <= new Date() || !session.user.active) return null;
  const permissions = Array.isArray(session.user.role.permissions) ? session.user.role.permissions as string[] : [];
  const linkedStores = session.user.stores.map((link) => ({ id: link.store.id, name: link.store.name, isPrimary: link.isPrimary }));
  const assignedStores = permissions.includes("*")
    ? (await db.store.findMany({ where: { active: true }, orderBy: { name: "asc" } })).map((store) => ({ id: store.id, name: store.name, isPrimary: store.id === session.user.primaryStoreId }))
    : linkedStores;
  return {
    id: session.user.id, name: session.user.name, username: session.user.username,
    role: { id: session.user.role.id, name: session.user.role.name },
    permissions,
    assignedStores,
  };
}
export async function requireUser(permission?: string) {
  const user = await currentUser();
  if (!user) throw unauthorized();
  if (permission && !user.permissions.includes("*") && !user.permissions.includes(permission)) throw forbidden();
  return user;
}
export function assertStoreAccess(user: NonNullable<Awaited<ReturnType<typeof currentUser>>>, storeId: string, write = false) {
  if (user.permissions.includes("*")) return;
  const assigned = user.assignedStores.some((store) => store.id === storeId);
  if (!assigned && write) throw forbidden();
}
