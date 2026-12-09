import { z } from "zod";
export const productCreateSchema = z.object({
  sku: z.string().trim().min(1).max(80), name: z.string().trim().min(1).max(180), description: z.string().max(10000).optional(),
  purchaseCost: z.string().regex(/^\d+(\.\d{1,2})?$/), sellingPrice: z.string().regex(/^\d+(\.\d{1,2})?$/),
  discountPrice: z.string().regex(/^\d+(\.\d{1,2})?$/).nullable().optional(), imageUrl: z.url().max(1000).optional(),
  categoryId: z.string().optional(), brandId: z.string().optional(), variants: z.array(z.object({ sku: z.string().trim().min(1).max(80), label: z.string().trim().min(1).max(180), attributes: z.record(z.string(), z.string()).optional() })).min(1).max(200),
});
export const listQuerySchema = z.object({ page: z.coerce.number().int().min(1).default(1), perPage: z.coerce.number().int().refine((n) => [10,25,50,100].includes(n)).default(25), search: z.string().trim().max(100).optional(), storeId: z.string().optional() });
