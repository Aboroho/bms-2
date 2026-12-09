import "server-only";
import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import type { Prisma } from "@/generated/prisma/client";
import { canonicalJson } from "@/backend/shared/domain/canonical-json";
import { createPublicId } from "@/backend/shared/domain/public-id";
import { getDatabase } from "@/backend/shared/infrastructure/database";

const TTL = 48 * 60 * 60 * 1000;
export class RefundError extends Error {
  constructor(readonly reason: "ORDER_NOT_FOUND" | "REFUND_NOT_FOUND" | "INVALID_AMOUNT" | "FUTURE_DATE" | "INVALID_METHOD" | "INVALID_REASON" | "NOTE_REQUIRED" | "LINE_NOT_ELIGIBLE" | "LIMIT_EXCEEDED" | "OVERRIDE_FORBIDDEN" | "OVERRIDE_REASON_REQUIRED" | "REASON_REQUIRED" | "VERSION_CONFLICT" | "IDEMPOTENCY_REUSED" | "ACTOR_UNAVAILABLE" | "CONCURRENT_REQUEST") { super(reason); this.name = "RefundError"; }
}
export type RefundInput = { amount: string; date: string; method: string; reason: string; note: string | null; orderLineId: string | null; overrideLimit: boolean; overrideReason: string | null };
const money = (value: unknown) => new Decimal(String(value ?? "0"));
function dto(refund: { publicId: string; refundNumber: string; orderId: string; amount: Prisma.Decimal; refundDate: Date; method: string; reasonCode: string; note: string | null; linkedOrderLine?: { publicId: string } | null; status: string; overrideLimit: boolean; overrideReason: string | null; version: number; creator?: { publicId: string; name: string } }) {
 return { id: refund.publicId, refundNumber: refund.refundNumber, orderId: refund.orderId, amount: refund.amount.toString(), date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(refund.refundDate), method: refund.method, reason: refund.reasonCode, note: refund.note, orderLineId: refund.linkedOrderLine?.publicId ?? null, status: refund.status, overrideLimit: refund.overrideLimit, overrideReason: refund.overrideReason, version: refund.version, ...(refund.creator ? { createdBy: refund.creator } : {}) };
}
async function options(tx: Prisma.TransactionClient, group: string, code: string) { return tx.settingOption.findFirst({ where: { settingGroup: group, code, isActive: true }, select: { id: true } }); }
async function checkInput(tx: Prisma.TransactionClient, orderId: bigint, input: RefundInput, actorPermissions: string[], excludedRefundId?: bigint) {
 const amount = new Decimal(input.amount);
 if (!amount.isFinite() || amount.lte(0) || amount.decimalPlaces() > 2 || amount.greaterThan("999999999999.99")) throw new RefundError("INVALID_AMOUNT");
 const refundDate = new Date(`${input.date}T00:00:00.000+06:00`);
 if (Number.isNaN(refundDate.getTime()) || !/^\\d{4}-\\d{2}-\\d{2}$/.test(input.date) || new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(refundDate) !== input.date) throw new RefundError("FUTURE_DATE");
 const todayDhaka = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
 if (input.date > todayDhaka) throw new RefundError("FUTURE_DATE");
 if (!await options(tx,"refund_methods",input.method)) throw new RefundError("INVALID_METHOD");
 if (!await options(tx,"refund_reasons",input.reason)) throw new RefundError("INVALID_REASON");
 if (input.reason === "other" && !input.note?.trim()) throw new RefundError("NOTE_REQUIRED");
 if (input.overrideLimit && !actorPermissions.includes("refunds.override")) throw new RefundError("OVERRIDE_FORBIDDEN");
 if (input.overrideLimit && !input.overrideReason?.trim()) throw new RefundError("OVERRIDE_REASON_REQUIRED");
 if (!input.overrideLimit && input.overrideReason) throw new RefundError("OVERRIDE_FORBIDDEN");
 const order = await tx.order.findUnique({ where: { id: orderId }, select: { id: true, publicId: true, orderNumber: true, channel: true, internalStatus: true, amountPaid: true, courierCollectedAmount: true, customerCollectableAmount: true, version: true } });
 if (!order) throw new RefundError("ORDER_NOT_FOUND");
 let lineId: bigint | null = null;
 if (input.orderLineId) {
   const line = await tx.orderLine.findFirst({ where: { publicId: input.orderLineId, orderId, lineStatus: { in: ["delivered", "returned", "partially_exchanged", "exchanged"] } }, select: { id: true } });
   if (!line) throw new RefundError("LINE_NOT_ELIGIBLE"); lineId = line.id;
 } else if (order.channel !== "in_store" && order.internalStatus !== "delivered" && order.internalStatus !== "partially_delivered" && order.internalStatus !== "returned" && order.internalStatus !== "partially_exchanged" && order.internalStatus !== "exchanged") throw new RefundError("LINE_NOT_ELIGIBLE");
 const cap = order.channel === "in_store" ? money(order.amountPaid) : order.courierCollectedAmount !== null ? money(order.courierCollectedAmount) : money(order.customerCollectableAmount);
 const refunds = await tx.refund.findMany({ where: { orderId, status: "recorded", ...(excludedRefundId ? { id: { not: excludedRefundId } } : {}) }, select: { amount: true } });
 const total = refunds.reduce((sum,row)=>sum.plus(row.amount.toString()),new Decimal(0));
 if (total.plus(amount).gt(cap) && !input.overrideLimit) throw new RefundError("LIMIT_EXCEEDED");
 return { order, amount, refundDate, lineId, totalRefunded: total.plus(amount), refundableRemaining: Decimal.max(0, cap.minus(total.plus(amount))) };
}
function idem(actor: bigint, method: string, route: string, key: string) { return createHash("sha256").update(`${actor}:${method}:${route}:${key}`).digest("hex"); }
async function getReplay(tx: Prisma.TransactionClient, key: string, hash: string) {
 const existing = await tx.idempotencyRecord.findUnique({where:{idempotencyKey:key}});
 if (!existing) return null;
 if (existing.expiresAt > new Date()) { if(existing.requestHash!==hash) throw new RefundError("IDEMPOTENCY_REUSED"); return {data:existing.responseJson,status:existing.responseStatus,replayed:true}; }
 await tx.idempotencyRecord.delete({where:{id:existing.id}}); return null;
}
async function saveReplay(tx: Prisma.TransactionClient,key:string,userId:bigint,method:string,route:string,hash:string,data:unknown,status:number) {
 await tx.idempotencyRecord.create({data:{idempotencyKey:key,userId,httpMethod:method,routeKey:route,requestHash:hash,responseStatus:status,responseJson:data as Prisma.InputJsonValue,expiresAt:new Date(Date.now()+TTL)}});
}
async function actorRecord(tx: Prisma.TransactionClient, actorPublicId:string) { const actor=await tx.user.findUnique({where:{publicId:actorPublicId},select:{id:true,status:true,publicId:true,name:true}}); if(!actor||actor.status!=="active") throw new RefundError("ACTOR_UNAVAILABLE"); return actor; }

export async function listRefunds(orderPublicId:string) {
 const db=getDatabase(),order=await db.order.findUnique({where:{publicId:orderPublicId},select:{id:true,publicId:true,channel:true,amountPaid:true,courierCollectedAmount:true,customerCollectableAmount:true,refunds:{orderBy:[{refundDate:"desc"},{id:"desc"}],select:{publicId:true,refundNumber:true,orderId:true,amount:true,refundDate:true,method:true,reasonCode:true,note:true,status:true,overrideLimit:true,overrideReason:true,version:true,createdById:true,linkedOrderLine:{select:{publicId:true}}}}}});
 if(!order) throw new RefundError("ORDER_NOT_FOUND");
 const active=order.refunds.filter(x=>x.status==="recorded"), total=active.reduce((v,x)=>v.plus(x.amount.toString()),new Decimal(0));
 const creators=await db.user.findMany({where:{id:{in:[...new Set(order.refunds.map(x=>x.createdById))]}},select:{id:true,publicId:true,name:true}}), creatorMap=new Map(creators.map(u=>[u.id.toString(),{publicId:u.publicId,name:u.name}]));
 const cap=order.channel==="in_store"?money(order.amountPaid):order.courierCollectedAmount!==null?money(order.courierCollectedAmount):money(order.customerCollectableAmount);
 return {orderId:order.publicId,refunds:order.refunds.map(x=>dto({...x,orderId:order.publicId,creator:creatorMap.get(x.createdById.toString())})),totalRefunded:total.toFixed(2),refundableRemaining:Decimal.max(0,cap.minus(total)).toFixed(2),methods:await db.settingOption.findMany({where:{settingGroup:"refund_methods",isActive:true},orderBy:{sortOrder:"asc"},select:{code:true,label:true}}),reasons:await db.settingOption.findMany({where:{settingGroup:"refund_reasons",isActive:true},orderBy:{sortOrder:"asc"},select:{code:true,label:true}})};
}
export async function createRefund(orderPublicId:string,input:RefundInput,actorPublicId:string,permissions:string[],clientKey:string) {
 const db=getDatabase(), actor=await actorRecord(db,actorPublicId), route=`/api/v1/orders/${orderPublicId}/refunds`, key=idem(actor.id,"POST",route,clientKey), hash=createHash("sha256").update(canonicalJson(input)).digest("hex");
 return db.$transaction(async tx=>{const prior=await getReplay(tx,key,hash);if(prior)return prior;const order=await tx.order.findUnique({where:{publicId:orderPublicId},select:{id:true,version:true}});if(!order)throw new RefundError("ORDER_NOT_FOUND");const checked=await checkInput(tx,order.id,input,permissions);const locked=await tx.order.updateMany({where:{id:order.id,version:order.version},data:{version:{increment:1},updatedById:actor.id}});if(locked.count!==1)throw new RefundError("CONCURRENT_REQUEST");const row=await tx.refund.create({data:{publicId:createPublicId(),refundNumber:`REF-${createPublicId().slice(-12)}`,orderId:order.id,amount:checked.amount.toFixed(2),refundDate:checked.refundDate,method:input.method,reasonCode:input.reason,note:input.note,linkedOrderLineId:checked.lineId,status:"recorded",overrideLimit:input.overrideLimit,overrideReason:input.overrideLimit?input.overrideReason:null,createdById:actor.id},include:{linkedOrderLine:{select:{publicId:true}}}});const data={...dto({...row,orderId:orderPublicId,creator:{publicId:actor.publicId,name:actor.name}}),orderId:orderPublicId,totalRefunded:checked.totalRefunded.toFixed(2),refundableRemaining:checked.refundableRemaining.toFixed(2)};await tx.activityLog.create({data:{publicId:createPublicId(),actorUserId:actor.id,action:"refund_recorded",module:"orders",recordType:"order",recordId:order.id,reason:input.overrideReason??input.note,afterJson:{refundId:row.publicId,refundNumber:row.refundNumber,amount:row.amount.toString(),method:row.method,reason:row.reasonCode,orderLineId:input.orderLineId,overrideLimit:row.overrideLimit,version:order.version+1}}});await saveReplay(tx,key,actor.id,"POST",route,hash,data,201);return{data,status:201,replayed:false};},{maxWait:10000,timeout:30000});
}
export async function changeRefund(orderPublicId:string,refundPublicId:string,input:Partial<RefundInput> & {version:number;reasonForChange:string},actorPublicId:string,permissions:string[],clientKey:string,voidRefund=false) {
 const db=getDatabase(),actor=await actorRecord(db,actorPublicId),method=voidRefund?"DELETE":"PATCH",route=`${method}:/api/v1/orders/${orderPublicId}/refunds/${refundPublicId}`,key=idem(actor.id,method,route,clientKey),hash=createHash("sha256").update(canonicalJson(input)).digest("hex");
 if(!input.reasonForChange.trim())throw new RefundError("REASON_REQUIRED");
 return db.$transaction(async tx=>{const prior=await getReplay(tx,key,hash);if(prior)return prior;const order=await tx.order.findUnique({where:{publicId:orderPublicId},select:{id:true,version:true}});if(!order)throw new RefundError("ORDER_NOT_FOUND");const current=await tx.refund.findFirst({where:{publicId:refundPublicId,orderId:order.id}});if(!current)throw new RefundError("REFUND_NOT_FOUND");if(current.version!==input.version)throw new RefundError("VERSION_CONFLICT");if(current.status!=="recorded")throw new RefundError("REFUND_NOT_FOUND");const refundInput=input as RefundInput;const checked=voidRefund?null:await checkInput(tx,order.id,refundInput,permissions,current.id);const locked=await tx.order.updateMany({where:{id:order.id,version:order.version},data:{version:{increment:1},updatedById:actor.id}});if(locked.count!==1)throw new RefundError("CONCURRENT_REQUEST");const row=voidRefund?await tx.refund.update({where:{id:current.id},data:{status:"voided",version:{increment:1},updatedById:actor.id}}):await tx.refund.update({where:{id:current.id},data:{amount:checked!.amount.toFixed(2),refundDate:checked!.refundDate,method:refundInput.method,reasonCode:refundInput.reason,note:refundInput.note,linkedOrderLineId:checked!.lineId,overrideLimit:refundInput.overrideLimit,overrideReason:refundInput.overrideLimit?refundInput.overrideReason:null,version:{increment:1},updatedById:actor.id},include:{linkedOrderLine:{select:{publicId:true}}}});const data={refund:voidRefund?{id:row.publicId,status:row.status,version:row.version}:dto({...row,orderId:orderPublicId}),orderVersion:order.version+1};await tx.activityLog.create({data:{publicId:createPublicId(),actorUserId:actor.id,action:voidRefund?"refund_voided":"refund_updated",module:"orders",recordType:"order",recordId:order.id,reason:input.reasonForChange,beforeJson:{refundId:current.publicId,amount:current.amount.toString(),method:current.method,reason:current.reasonCode,status:current.status},afterJson:data}});await saveReplay(tx,key,actor.id,method,route,hash,data,200);return{data,status:200,replayed:false};},{maxWait:10000,timeout:30000});
}
