import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/backend/modules/access-control/domain/password";

describe("password hashing", () => {
  it("verifies the original password without storing it verbatim", async () => {
    const password = "correct-horse-battery-staple";
    const encoded = await hashPassword(password);

    expect(encoded).not.toContain(password);
    await expect(verifyPassword(password, encoded)).resolves.toBe(true);
    await expect(verifyPassword("wrong-password", encoded)).resolves.toBe(false);
  });

  it("fails closed for malformed or unsupported hashes", async () => {
    await expect(verifyPassword("anything", "bcrypt$legacy" )).resolves.toBe(false);
    await expect(verifyPassword("anything", "scrypt$v1$bad$hash" )).resolves.toBe(false);
  });
});
