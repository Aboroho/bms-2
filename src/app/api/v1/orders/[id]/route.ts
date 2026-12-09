import { NextRequest } from "next/server";
import { db } from "@/backend/infrastructure-database";
import { requireUser } from "@/backend/modules/auth/application/session";
import { api } from "@/backend/shared/http";
import { notFound } from "@/backend/shared/errors";
export async function GET(request:NextRequest,context:{params:Promise<{id:string}>}){return api(request,async()=>{const user=await requireUser("orders.view");const{id}=await context.params;const order=await db.order.findUnique({where:{id},include:{store:{select:{id:true,name:true}},lines:{include:{variant:{select:{sku:true,label:true}}}},statusHistory:{include:{actor:{select:{id:true,name:true}}},orderBy:{createdAt:"desc"}}}});if(!order||(!user.permissions.includes("*")&&!user.assignedStores.some(s=>s.id===order.storeId)))throw notFound();const canViewCost=user.permissions.includes("*")||user.permissions.includes("costs.view");return{...order,lines:order.lines.map(({variant,...line})=>({...line,variant,...(!canViewCost?{costSnapshot:undefined}:{})}))};});}
