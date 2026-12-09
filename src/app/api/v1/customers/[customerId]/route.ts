import { getCustomer, CustomerCommandError } from "@/backend/modules/customers/application/customer-service";
import { customerApiError } from "@/backend/modules/customers/transport/customer-api-errors";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
export const runtime="nodejs";
export const GET=withPermissionApi("customers.view",async(request,context)=>{const id=new URL(request.url).pathname.split("/").at(-1)??"";if(!/^[0-9A-HJKMNP-TV-Z]{26}$/i.test(id))throw new ApiHttpError(404,"NOT_FOUND","The customer was not found.");try{return apiSuccessResponse(await getCustomer(id),context.requestId);}catch(error){if(error instanceof CustomerCommandError)throw customerApiError(error);throw error;}});
