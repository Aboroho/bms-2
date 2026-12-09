import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@/generated/prisma/client";

function createClient() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!url.hostname || !url.pathname.slice(1)) throw new Error("DATABASE_URL must point to the provisioned MySQL database");
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    connectionLimit: 10,
    acquireTimeout: 10_000,
    idleTimeout: 300,
  });
  return new PrismaClient({ adapter });
}
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
function getClient() {
  if (!globalForPrisma.prisma) globalForPrisma.prisma = createClient();
  return globalForPrisma.prisma;
}
/** Defer environment parsing and connection-pool creation until a route actually touches the database. */
export const db = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const value = Reflect.get(getClient(), property);
    return typeof value === "function" ? value.bind(getClient()) : value;
  },
});
