import "server-only";
import { z } from "zod";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url().optional(),
});

let cached: z.infer<typeof environmentSchema> | undefined;

/** Parse server configuration lazily so build-time tooling doesn't require deployment secrets. */
export function getEnvironment() {
  if (cached) return cached;
  const result = environmentSchema.safeParse(process.env);
  if (!result.success) {
    const details = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Invalid server environment configuration: ${details}`);
  }
  cached = result.data;
  return cached;
}
