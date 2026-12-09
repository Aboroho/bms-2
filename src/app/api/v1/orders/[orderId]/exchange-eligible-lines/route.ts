import { z } from "zod";
import { getExchangeEligibleLines } from "@/backend/modules/orders/application/order-exchange-service";
import { getOrder, OrderCommandError } from "@/backend/modules/orders/application/order-service";
import { orderApiError } from "@/backend/modules/orders/transport/order-api-errors";
import { requireStoreAccess, withAuthenticatedApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime="nodejs";
const publicId=z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/i);
export const GET=withAuthenticatedApi(async(request,context)=>{if(!context.user.permissions.includes("orders.view")||!context.user.permissions.includes("exchanges.manage"))throw new ApiHttpError(403,"FORBIDDEN","Both order-view and exchange-management permissions are required.");const id=new URL(request.url).pathname.split("/").at(-2)??"";if(!publicId.safeParse(id).success)throw new ApiHttpError(404,"NOT_FOUND","The order was not found.");try{const order=await getOrder(id,false);requireStoreAccess(context.user,order.order.store.id);return apiSuccessResponse((await getExchangeEligibleLines(id)).data,context.requestId);}catch(error){if(error instanceof OrderCommandError)throw orderApiError(error);throw error;}});
