import { getOrder, OrderCommandError } from "@/backend/modules/orders/application/order-service";
import { orderApiError } from "@/backend/modules/orders/transport/order-api-errors";
import { requireStoreAccess, withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime="nodejs";
export const GET=withPermissionApi("orders.view",async(request,context)=>{const id=new URL(request.url).pathname.split("/").at(-1)??"";if(!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id))throw new ApiHttpError(404,"NOT_FOUND","The order was not found.");try{const result=await getOrder(id,context.user.permissions.includes("costs.view"));requireStoreAccess(context.user,result.order.store.id);return apiSuccessResponse(result,context.requestId);}catch(error){if(error instanceof OrderCommandError)throw orderApiError(error);throw error;}});
