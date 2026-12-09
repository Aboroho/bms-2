import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { db } from "@/backend/infrastructure-database";
import { api, bodyOf } from "@/backend/shared/http";
import { AppError, unauthorized } from "@/backend/shared/errors";
import { createSession } from "@/backend/modules/auth/application/session";

const schema = z.object({ usernameOrEmail: z.string().trim().min(1).max(190), password: z.string().min(1).max(200) });
export async function POST(request: NextRequest) {
  return api(request, async () => {
    const input = await bodyOf(request, schema);
    const key = createHash("sha256").update(input.usernameOrEmail.trim().toLowerCase()).digest("hex");
    const now = new Date();
    const attempt = await db.authAttempt.findUnique({ where: { key } });
    if (attempt?.blockedUntil && attempt.blockedUntil > now) throw new AppError(429, "LOGIN_RATE_LIMITED", "Too many unsuccessful attempts. Try again in 15 minutes.");
    const user = await db.user.findFirst({ where: { OR: [{ username: input.usernameOrEmail }, { email: input.usernameOrEmail }] }, select: { id: true, passwordHash: true, active: true } });
    if (!user || !user.active || !(await bcrypt.compare(input.password, user.passwordHash))) {
      const inWindow = attempt && now.getTime() - attempt.windowStartedAt.getTime() < 15 * 60_000;
      const attempts = (inWindow ? attempt.attempts : 0) + 1;
      const blockedUntil = attempts >= 5 ? new Date(now.getTime() + 15 * 60_000) : null;
      await db.authAttempt.upsert({
        where: { key },
        create: { key, attempts, windowStartedAt: now, blockedUntil },
        update: { attempts, windowStartedAt: inWindow ? attempt.windowStartedAt : now, blockedUntil },
      });
      throw unauthorized();
    }
    await db.authAttempt.deleteMany({ where: { key } });
    await createSession(user.id);
    return { authenticated: true };
  });
}
