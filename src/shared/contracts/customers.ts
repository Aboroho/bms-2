import { z } from "zod";
const phone = z.string().trim().max(30).optional().nullable();
export const customerUpsertSchema = z.object({
  name: z.string().trim().min(1).max(160),
  phone,
  alternatePhone: phone,
  email: z.email().max(190).optional().nullable().or(z.literal("")),
  addresses: z.array(z.object({ id: z.string().optional(), label: z.string().trim().max(80).optional().nullable(), address: z.string().trim().min(1).max(1000), city: z.string().trim().max(120).optional().nullable(), isDefault: z.boolean().default(false) })).max(20).optional(),
});
export const customerArchiveSchema = z.object({ reason: z.string().trim().min(1).max(500) });
