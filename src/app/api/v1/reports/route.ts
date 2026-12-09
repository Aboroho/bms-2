import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const GET=withPermissionApi("reports.view",async(_request,context)=>apiSuccessResponse({reports:[{id:"inventory/current-stock",label:"Current stock",requiresCosts:false},{id:"inventory/stock-by-store",label:"Stock by store",requiresCosts:false},{id:"inventory/low-stock",label:"Low stock",requiresCosts:false},{id:"inventory/valuation",label:"Inventory valuation",requiresCosts:true}]},context.requestId));
