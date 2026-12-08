import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    // Intentionally no fallback database: Prisma tasks that connect must be explicitly configured.
    url: process.env.DATABASE_URL ?? "",
  },
});
