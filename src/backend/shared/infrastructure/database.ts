import "server-only";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "@/generated/prisma/client";
import { getEnvironment } from "./environment";

const prismaGlobal = globalThis as typeof globalThis & { prismaClient?: PrismaClient };

/** Return the process-wide Prisma client; connection details are read only on the server. */
export function getDatabase(): PrismaClient {
  if (prismaGlobal.prismaClient) return prismaGlobal.prismaClient;

  const { DATABASE_URL } = getEnvironment();
  if (!DATABASE_URL) {
    throw new Error("DATABASE_URL must be configured before database access.");
  }

  const adapter = new PrismaMariaDb(DATABASE_URL);
  const client = new PrismaClient({ adapter });
  prismaGlobal.prismaClient = client;
  return client;
}
