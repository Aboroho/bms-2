import { z } from "zod";
export const transferCreateSchema = z.object({
  sourceStoreId: z.string().min(1),
  destinationStoreId: z.string().min(1),
  reason: z.string().trim().max(500).optional(),
  lines: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().positive().max(100000) })).min(1).max(200),
}).superRefine((input, context) => {
  if (input.sourceStoreId === input.destinationStoreId) context.addIssue({ code: "custom", path: ["destinationStoreId"], message: "Source and destination must be different stores." });
  if (new Set(input.lines.map((line) => line.variantId)).size !== input.lines.length) context.addIssue({ code: "custom", path: ["lines"], message: "A variant can appear only once in a transfer." });
});
export const transferReasonSchema = z.object({ reason: z.string().trim().min(1).max(500) });
export type TransferCreate = z.infer<typeof transferCreateSchema>;
