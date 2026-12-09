import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/backend/infrastructure-database";
import { AppError, conflict, forbidden, notFound, validationError } from "@/backend/shared/errors";
import { weightedAverage } from "@/backend/shared/money";
import type { Prisma } from "@/generated/prisma/client";
type Input={storeId?:string;receivedAt?:string;reason?:string;lines:{purchaseLineId:string;quantity:number;actualUnitCost:string}[]};
function assertStore(user:{permissions:string[];assignedStores:{id:string}[]},id:string){if(!user.permissions.includes("*")&&!user.assignedStores.some(s=>s.id===id))throw forbidden()}
async function nextReceiptNumber(tx:Prisma.TransactionClient){const name="receipts";await tx.documentSequence.upsert({where:{name},create:{name,value:1n},update:{value:{increment:1n}}});const n=(await tx.documentSequence.findUniqueOrThrow({where:{name}})).value;return `RCV-${String(n).padStart(6,"0")}`}
export async function receivePurchase(user:{id:string;permissions:string[];assignedStores:{id:string}[]},purchaseId:string,input:Input,idempotencyKey?:string){
 if(new Set(input.lines.map(l=>l.purchaseLineId)).size!==input.lines.length)throw validationError("A purchase line may appear only once in a receiving batch.");
 const requestHash=createHash("sha256").update(JSON.stringify({purchaseId,input})).digest("hex");
 return db.$transaction(async tx=>{
  if(idempotencyKey){const prior=await tx.idempotencyRecord.findUnique({where:{userId_key:{userId:user.id,key:idempotencyKey}}});if(prior){if(prior.requestHash!==requestHash)throw new AppError(409,"IDEMPOTENCY_KEY_REUSED","This idempotency key was used for a different request.");return prior.response as object}}
  await tx.$queryRaw`SELECT id FROM purchases WHERE id = ${purchaseId} FOR UPDATE`;
  const purchase=await tx.purchase.findUnique({where:{id:purchaseId},include:{lines:{include:{variant:true}}}});if(!purchase)throw notFound();
  if(purchase.status==="CANCELLED"||purchase.status==="RECEIVED")throw conflict("This purchase cannot receive more stock.");
  const storeId=input.storeId??purchase.storeId;assertStore(user,storeId);
  const selected=input.lines.map(x=>{const line=purchase.lines.find(l=>l.id===x.purchaseLineId);if(!line)throw validationError("A selected item does not belong to this purchase.");const remaining=Math.max(0,line.orderedQuantity-line.receivedQuantity);if(x.quantity>remaining&&(!user.permissions.includes("*")&&!user.permissions.includes("purchases.receive_over")))throw new AppError(403,"OVER_RECEIVE_PERMISSION_REQUIRED",`Receiving more than the remaining quantity for ${line.variant.sku} requires administrator approval.`,{remaining,requested:x.quantity});if(x.quantity>remaining&&!(input.reason&&input.reason.trim().length>=5))throw validationError("A reason is required to receive more than ordered.");return{...x,line,remaining}}).sort((a,b)=>a.line.variantId.localeCompare(b.line.variantId));
  const lockIds=[...new Set(selected.map(x=>x.line.variantId))];for(const id of lockIds)await tx.$queryRaw`SELECT id FROM product_variants WHERE id = ${id} FOR UPDATE`;
  const receivedAt=input.receivedAt?new Date(input.receivedAt):new Date();const receiptNumber=await nextReceiptNumber(tx);
  const batch=await tx.receivingBatch.create({data:{receiptNumber,purchaseId,storeId,receivedAt,actorId:user.id}});
  for(const item of selected){
   const variant=await tx.productVariant.findUniqueOrThrow({where:{id:item.line.variantId},include:{balances:true}});
   const existingQuantity=variant.balances.reduce((sum,b)=>sum+Math.max(0,b.onHand+b.pendingInspection),0);
   const nextCost=weightedAverage(existingQuantity,variant.averageCost.toString(),item.quantity,item.actualUnitCost);
   await tx.inventoryBalance.upsert({where:{variantId_storeId:{variantId:item.line.variantId,storeId}},create:{variantId:item.line.variantId,storeId,onHand:item.quantity},update:{}});
   await tx.$executeRaw`UPDATE inventory_balances SET on_hand = on_hand + ${item.quantity}, version = version + 1 WHERE variant_id = ${item.line.variantId} AND store_id = ${storeId}`;
   await tx.productVariant.update({where:{id:item.line.variantId},data:{averageCost:nextCost,purchaseCost:item.actualUnitCost}});
   await tx.purchaseLine.update({where:{id:item.line.id},data:{receivedQuantity:{increment:item.quantity}}});
   await tx.receivingBatchLine.create({data:{batchId:batch.id,purchaseLineId:item.line.id,variantId:item.line.variantId,quantity:item.quantity,actualUnitCost:item.actualUnitCost}});
   await tx.inventoryMovement.create({data:{variantId:item.line.variantId,storeId,bucket:"ON_HAND",quantity:item.quantity,type:"PURCHASE_RECEIPT",referenceType:"receiving_batch",referenceId:batch.id,actorId:user.id}});
  }
  const lines=await tx.purchaseLine.findMany({where:{purchaseId}});const status=lines.every(l=>l.receivedQuantity>=l.orderedQuantity)?"RECEIVED":"PARTIALLY_RECEIVED";
  await tx.purchase.update({where:{id:purchaseId},data:{status,version:{increment:1}}});
  await tx.activityLog.create({data:{actorId:user.id,action:"purchase.received",module:"purchases",resourceId:purchaseId,reason:input.reason,after:{receiptNumber,storeId,lineCount:selected.length,status}}});
  const response={id:batch.id,receiptNumber,purchaseId,storeId,receivedAt:receivedAt.toISOString(),lines:selected.map(x=>({purchaseLineId:x.line.id,quantity:x.quantity,actualUnitCost:x.actualUnitCost})),purchaseStatus:status};
  if(idempotencyKey)await tx.idempotencyRecord.create({data:{userId:user.id,key:idempotencyKey,requestHash,response}});
  return response;
 },{timeout:25000});
}
