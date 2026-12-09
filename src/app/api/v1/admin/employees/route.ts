import { z } from "zod";
import { createEmployee, listEmployees } from "@/backend/modules/access-control/application/employee-service";
import { EmployeeError } from "@/backend/modules/access-control/application/employee-service";
import { employeeApiError } from "@/backend/modules/access-control/transport/employee-api-errors";
import { assertSameOrigin } from "@/backend/modules/access-control/transport/session-cookie";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { parseListQuery } from "@/backend/shared/transport/list-query";
import { readUtf8Body } from "@/backend/shared/transport/request-body";
export const runtime="nodejs";
const schema=z.object({name:z.string().trim().min(1).max(160),phone:z.string().trim().max(30).nullable(),email:z.string().trim().email().max(190).nullable(),address:z.string().trim().max(10000).nullable(),designation:z.string().trim().max(100).nullable(),joinDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),employmentStatus:z.enum(["active","left"]),linkedUserId:z.string().length(26).nullable()}).strict();
const keyPattern=/^[A-Za-z0-9._:-]{8,100}$/;
async function readBody(request:Request){if(!request.headers.get("content-type")?.toLowerCase().startsWith("application/json"))throw new ApiHttpError(400,"UNSUPPORTED_MEDIA_TYPE","Send the request as JSON.");let body:unknown;try{body=JSON.parse(await readUtf8Body(request,16*1024));}catch(e){if(e instanceof ApiHttpError)throw e;throw new ApiHttpError(400,"MALFORMED_JSON","The request body must contain valid JSON.");}const parsed=schema.safeParse(body);if(!parsed.success)throw new ApiHttpError(422,"VALIDATION_ERROR","Check the employee fields.",Object.fromEntries(parsed.error.issues.map(i=>[String(i.path[0]??"_request"),[i.message]])));return parsed.data;}
export const GET=withPermissionApi("employees.manage",async(request,context)=>{const query=parseListQuery(request,["createdAt","name"]),url=new URL(request.url),status=url.searchParams.get("status");if(status&&status!=="active"&&status!=="left")throw new ApiHttpError(400,"INVALID_QUERY","Employee status filter is invalid.");const result=await listEmployees({...query,perPage:query.perPage as 10|25|50|100,status:status as "active"|"left"|undefined});return apiSuccessResponse(result,context.requestId);});
export const POST=withPermissionApi("employees.manage",async(request,context)=>{assertSameOrigin(request);const key=request.headers.get("Idempotency-Key");if(!key||!keyPattern.test(key))throw new ApiHttpError(400,"IDEMPOTENCY_KEY_REQUIRED","Send a valid Idempotency-Key header.");const input=await readBody(request);try{const result=await createEmployee(input,context.user.id,key);return apiSuccessResponse(result.data,context.requestId,{replayed:result.replayed},result.status);}catch(e){if(e instanceof EmployeeError)throw employeeApiError(e);throw e;}});
