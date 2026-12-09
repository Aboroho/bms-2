import Decimal from "decimal.js";
import { inventorySummary, listActiveInventoryStores, listInventory } from "@/backend/modules/inventory/application/inventory-service";
import { withPermissionApi, requireStoreAccess } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";

export const runtime="nodejs";
const publicId=/^[0-9A-HJKMNP-TV-Z]{26}$/i;
export const GET=withPermissionApi("reports.view",async(request,context)=>{
 const url=new URL(request.url),report=url.pathname.split("/api/v1/reports/")[1]?.split("/").map(decodeURIComponent).join("/")??"";
 const permitted=["inventory/current-stock","inventory/stock-by-store","inventory/low-stock","inventory/valuation"];
 if(!permitted.includes(report))throw new ApiHttpError(404,"REPORT_NOT_FOUND","This report is not implemented yet.");
 if(report==="inventory/valuation"&&!context.user.permissions.includes("costs.view"))throw new ApiHttpError(403,"FORBIDDEN","Cost visibility permission is required for inventory valuation.");
 const storeId=url.searchParams.get("storeId")??undefined;if(storeId){if(!publicId.test(storeId))throw new ApiHttpError(400,"INVALID_QUERY","Store filter is invalid.");requireStoreAccess(context.user,storeId,{mode:"read"});}
 const storeScope=url.searchParams.get("storeScope");if(storeScope&&storeScope!=="all"&&storeScope!=="assigned")throw new ApiHttpError(400,"INVALID_QUERY","Store scope is invalid.");
 let storeIds:string[]|undefined;if(!storeId){if(context.user.role.name!=="Administrator"){storeIds=context.user.assignedStores.map(s=>s.id);}else if(storeScope==="assigned"){storeIds=context.user.assignedStores.map(s=>s.id);}else if(storeScope==="all"){storeIds=await listActiveInventoryStores();}}
 const page=Number(url.searchParams.get("page")??"1"),perPage=Number(url.searchParams.get("perPage")??"25"),search=url.searchParams.get("search")?.trim()||undefined;
 if(!Number.isInteger(page)||page<1||!Number.isInteger(perPage)||![10,25,50,100].includes(perPage)||search&&search.length>100)throw new ApiHttpError(400,"INVALID_QUERY","Invalid report pagination or search filter.");
 const stockStatus=report==="inventory/low-stock"?["low"]:undefined;
 const result=await listInventory({storeId,storeIds,search,stockStatus,page,perPage,includeCosts:report==="inventory/valuation"});
 let data:unknown=result.data;
 if(report==="inventory/stock-by-store")data=result.data.map(row=>({variantId:row.id,sku:row.sku,product:row.product,stores:row.stores}));
 if(report==="inventory/valuation"){const costRows=result.data as Array<{id:string;sku:string;product:unknown;averageCost:string;totals:{onHand:number;pendingInspection:number;inTransit:number;damaged:number}}>;data=costRows.map(row=>{const onHandInspection=new Decimal(row.totals.onHand+row.totals.pendingInspection).mul(row.averageCost),inTransit=new Decimal(row.totals.inTransit).mul(row.averageCost);return{variantId:row.id,sku:row.sku,product:row.product,quantities:{onHand:row.totals.onHand,pendingInspection:row.totals.pendingInspection,inTransit:row.totals.inTransit,damagedExcluded:row.totals.damaged},averageCost:row.averageCost,onHandAndPendingInspectionValue:onHandInspection.toFixed(2),inTransitValue:inTransit.toFixed(2),totalValue:onHandInspection.plus(inTransit).toFixed(2)};});}
 const summary=report==="inventory/current-stock"||report==="inventory/low-stock"?await inventorySummary({storeId,storeIds,includeCosts:false}):undefined;
 return apiSuccessResponse({report,data,...(summary?{summary}:{}),metadata:{generatedAt:new Date().toISOString(),dateBasis:"current"}},context.requestId,{page:result.meta.page,perPage:result.meta.perPage,total:result.meta.totalItems,totalPages:result.meta.totalPages});
});
