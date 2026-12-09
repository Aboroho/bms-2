import { z } from "zod";
import { matchCustomersByPhone, CustomerCommandError } from "@/backend/modules/customers/application/customer-service";
import { customerApiError } from "@/backend/modules/customers/transport/customer-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withAuthenticatedApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
export const runtime="nodejs";
export const POST=withAuthenticatedApi(async(request,context)=>{assertSameOrigin(request);if(!context.user.permissions.some(permission=>["customers.create","orders.create"].includes(permission)))throw new ApiHttpError(403,"FORBIDDEN","You do not have permission to match customers.");if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))throw new ApiHttpError(400,"UNSUPPORTED_MEDIA_TYPE","Send the request as JSON.");let body:unknown;try{body=JSON.parse(await readUtf8Body(request,4096));}catch(error){if(error instanceof ApiHttpError)throw error;throw new ApiHttpError(400,"MALFORMED_JSON","The request body must contain valid JSON.");}const parsed=z.object({phone:z.string().trim().min(7).max(30)}).strict().safeParse(body);if(!parsed.success)throw new ApiHttpError(422,"VALIDATION_ERROR","Enter a valid phone number.");try{return apiSuccessResponse(await matchCustomersByPhone(parsed.data.phone),context.requestId);}catch(error){if(error instanceof CustomerCommandError)throw customerApiError(error);throw error;}});
