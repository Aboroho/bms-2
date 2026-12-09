import { z } from "zod";
export const orderCreateSchema = z.object({
  storeId: z.string().min(1), channel: z.enum(["FACEBOOK", "IN_STORE", "OTHER"]), orderDate: z.iso.datetime().optional(),
  customerId: z.string().optional(), customerName: z.string().trim().min(1).max(160), customerPhone: z.string().trim().max(30).optional(),
  deliveryAddress: z.string().trim().max(1000).optional(), deliveryCharge: z.string().regex(/^\d+(\.\d{1,2})?$/).default("0.00"),
  orderDiscount: z.object({ type: z.enum(["FIXED","PERCENTAGE"]), value: z.string().regex(/^\d+(\.\d{1,2})?$/) }).default({type:"FIXED",value:"0.00"}), notes: z.string().max(500).optional(),
  lines: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1).max(10000), unitPrice: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(), lineDiscount: z.object({type:z.enum(["FIXED","PERCENTAGE"]),value:z.string().regex(/^\d+(\.\d{1,2})?$/)}).default({type:"FIXED",value:"0.00"}) })).min(1).max(100),
});
export const orderActionSchema = z.object({ version: z.number().int().positive().optional(), reason: z.string().trim().min(5).max(500).optional(), confirmation: z.boolean().optional(), deliveredAt: z.iso.datetime().optional() });
