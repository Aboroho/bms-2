import "server-only";
import { createHash } from "node:crypto";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import type { Prisma } from "@/generated/prisma/client";
import { getDatabase } from "@/backend/shared/infrastructure/database";
import { createPublicId } from "@/backend/shared/domain/public-id";

export class PurchaseCommandError extends Error { constructor(readonly reason: string) { super(reason); this.name = "PurchaseCommandError"; } }
const purchaseSelect = { id: true, publicId: true, purchaseNumber: true, purchaseDate: true, status: true, note: true, orderedTotal: true, version: true, supplier: { select: { publicId: true, name: true } }, defaultStore: { select: { publicId: true, name: true } }, lines: { select: { variant: { select: { publicId: true } }, productTitleSnapshot: true, variantSkuSnapshot: true, variantLabelSnapshot: true, orderedQuantity: true, receivedQuantity: true, overReceivedQuantity: true, unitCost: true, lineTotal: true } } } satisfies Prisma.PurchaseSelect;
function present(row: Prisma.PurchaseGetPayload<{ select: typeof purchaseSelect }>) { return { id: row.publicId, purchaseNumber: row.purchaseNumber, supplier: { id: row.supplier.publicId, name: row.supplier.name }, defaultStore: { id: row.defaultStore.publicId, name: row.defaultStore.name }, purchaseDate: row.purchaseDate.toISOString().slice(0, 10), status: row.status, note: row.note, orderedTotal: row.orderedTotal.toFixed(2), version: row.version, lines: row.lines.map((line) => ({ variantId: line.variant.publicId, productName: line.productTitleSnapshot, sku: line.variantSkuSnapshot, variantLabel: line.variantLabelSnapshot, orderedQuantity: line.orderedQuantity, receivedQuantity: line.receivedQuantity, remainingQuantity: Math.max(0, line.orderedQuantity - line.receivedQuantity), overReceivedQuantity: line.overReceivedQuantity, unitCost: line.unitCost.toFixed(2), lineTotal: line.lineTotal.toFixed(2) })) }; }
export async function listPurchases(input: { search?: string; status?: "pending" | "partially_received" | "received" | "cancelled"; storeIds?: string[]; page: number; perPage: number }) {
 const db = getDatabase(); const where: Prisma.PurchaseWhereInput = { ...(input.storeIds ? { defaultStore: { publicId: { in: input.storeIds } } } : {}), ...(input.status ? { status: input.status } : {}), ...(input.search ? { OR: [{ purchaseNumber: { contains: input.search } }, { supplier: { name: { contains: input.search } } }] } : {}) };
 const [rows,total]=await db.$transaction([db.purchase.findMany({where,select:purchaseSelect,orderBy:[{purchaseDate:"desc"},{id:"desc"}],skip:(input.page-1)*input.perPage,take:input.perPage}),db.purchase.count({where})]);
 return { data: rows.map(present), meta: {page:input.page,perPage:input.perPage,totalItems:total,totalPages:Math.ceil(total/input.perPage)} };
}
export async function getPurchase(id: string) { const row=await getDatabase().purchase.findUnique({where:{publicId:id},select:purchaseSelect}); if(!row) throw new PurchaseCommandError("PURCHASE_NOT_FOUND"); return present(row); }
export async function createPurchase(input: { supplierId:string; defaultStoreId:string; purchaseDate:string; note?:string|null; lines:Array<{variantId:string;orderedQuantity:number;unitCost:string}> }, actorPublicId:string, clientKey:string) {
 const db=getDatabase(); return db.$transaction(async tx=>{
  const [actor,supplier,store]=await Promise.all([tx.user.findUnique({where:{publicId:actorPublicId},select:{id:true,status:true}}),tx.supplier.findUnique({where:{publicId:input.supplierId},select:{id:true,status:true}}),tx.store.findUnique({where:{publicId:input.defaultStoreId},select:{id:true,status:true}})]);
  if(!actor||actor.status!=="active") throw new PurchaseCommandError("ACTOR_NOT_FOUND"); if(!supplier||supplier.status!=="active") throw new PurchaseCommandError("SUPPLIER_NOT_FOUND"); if(!store||store.status!=="active") throw new PurchaseCommandError("STORE_NOT_FOUND");
  const requestHash=createHash("sha256").update(canonicalJson(input)).digest("hex"), routeKey="/api/v1/purchases", idempotencyKey=createHash("sha256").update(`${actor.id}:POST:${routeKey}:${clientKey}`).digest("hex");
  const prior=await tx.idempotencyRecord.findUnique({where:{idempotencyKey}}); if(prior&&prior.expiresAt>new Date()){if(prior.requestHash!==requestHash)throw new PurchaseCommandError("IDEMPOTENCY_KEY_REUSED");return {purchase:prior.responseJson,replayed:true};} if(prior) await tx.idempotencyRecord.delete({where:{idempotencyKey}});
  const date=new Date(`${input.purchaseDate}T00:00:00.000Z`); if(!Number.isFinite(date.getTime())||date>new Date()) throw new PurchaseCommandError("INVALID_PURCHASE");
  const variantIds=input.lines.map(line=>line.variantId); if(new Set(variantIds).size!==variantIds.length) throw new PurchaseCommandError("DUPLICATE_VARIANT");
  const variants=await tx.productVariant.findMany({where:{publicId:{in:variantIds},status:"active"},select:{id:true,publicId:true,sku:true,product:{select:{title:true}},attributes:{select:{attribute:{select:{name:true}},attributeValue:{select:{value:true}}}}}});
  if(variants.length!==variantIds.length) throw new PurchaseCommandError("VARIANT_NOT_FOUND");
  const byId=new Map(variants.map(v=>[v.publicId,v])); const publicId=createPublicId(); const purchaseNumber=`PO-${date.toISOString().slice(0,10).replaceAll("-","")}-${publicId.slice(-6)}`;
  const lines=input.lines.map(line=>{const variant=byId.get(line.variantId)!;const cost=Number(line.unitCost);if(!Number.isFinite(cost)||cost<0||!Number.isInteger(line.orderedQuantity)||line.orderedQuantity<1)throw new PurchaseCommandError("INVALID_PURCHASE");const total=(cost*line.orderedQuantity).toFixed(2);return {variantId:variant.id,productTitleSnapshot:variant.product.title,variantSkuSnapshot:variant.sku,variantLabelSnapshot:variant.attributes.map(a=>`${a.attribute.name}: ${a.attributeValue.value}`).join(", "),orderedQuantity:line.orderedQuantity,unitCost:cost.toFixed(2),lineTotal:total,createdById:actor.id};});
  const total=lines.reduce((sum,line)=>sum+Number(line.lineTotal),0).toFixed(2);
  const row=await tx.purchase.create({data:{publicId,purchaseNumber,supplierId:supplier.id,defaultStoreId:store.id,purchaseDate:date,note:input.note?.trim()||null,orderedTotal:total,createdById:actor.id,lines:{create:lines}},select:purchaseSelect});
  const purchase=present(row);
  await tx.activityLog.create({data:{publicId:createPublicId(),actorUserId:actor.id,action:"created",module:"purchasing",recordType:"purchase",recordId:row.id,afterJson:{purchaseNumber,status:row.status,orderedTotal:total} as Prisma.InputJsonValue}});
  await tx.idempotencyRecord.create({data:{idempotencyKey,userId:actor.id,httpMethod:"POST",routeKey,requestHash,responseStatus:201,responseJson:{purchase} as Prisma.InputJsonValue,expiresAt:new Date(Date.now()+48*60*60*1000)}});
  return {purchase,replayed:false};
 },{maxWait:10000,timeout:30000});
}
