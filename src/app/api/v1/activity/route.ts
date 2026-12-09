import { z } from "zod";
import { listActivity, type ActivityQuery } from "@/backend/modules/activity/application/activity-query-service";
import { withPermissionApi } from "@/backend/shared/transport/authenticated-api";
import { ApiHttpError, apiSuccessResponse } from "@/backend/shared/transport/api-handler";
import { parseListQuery } from "@/backend/shared/transport/list-query";

export const runtime = "nodejs";
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const idPattern = /^\d{1,20}$/;
function dhakaDate(value: string, inclusiveEnd = false): Date {
  const [year, month, day] = value.split("-").map(Number), date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new ApiHttpError(400, "INVALID_QUERY", "Date filters must be valid calendar dates.");
  if (inclusiveEnd) date.setUTCDate(date.getUTCDate() + 1);
  return new Date(date.getTime() - 6 * 60 * 60 * 1000 - (inclusiveEnd ? 1 : 0));
}
export const GET = withPermissionApi("activity.view", async (request, context) => {
  const base = parseListQuery(request, ["createdAt", "module", "action"]), params = new URL(request.url).searchParams;
  const raw = {
    user: params.get("user") || undefined, module: params.get("module") || undefined, action: params.get("action") || undefined,
    recordType: params.get("recordType") || undefined, recordId: params.get("recordId") || undefined,
    from: params.get("from") || undefined, to: params.get("to") || undefined,
  };
  const parsed = z.object({ user: z.string().max(26).optional(), module: z.string().max(60).optional(), action: z.string().max(100).optional(), recordType: z.string().max(40).optional(), recordId: z.string().regex(idPattern).optional(), from: z.string().regex(dayPattern).optional(), to: z.string().regex(dayPattern).optional() }).strict().safeParse(raw);
  if (!parsed.success) throw new ApiHttpError(400, "INVALID_QUERY", "One or more activity filters are invalid.");
  const filter = parsed.data;
  const from = filter.from ? dhakaDate(filter.from) : undefined, to = filter.to ? dhakaDate(filter.to, true) : undefined;
  if (from && to && from > to) throw new ApiHttpError(400, "INVALID_QUERY", "The start date must not be after the end date.");
  const result = await listActivity({ ...base, sort: base.sort as ActivityQuery["sort"], ...filter, recordId: filter.recordId ? BigInt(filter.recordId) : undefined, from, to });
  return apiSuccessResponse(result, context.requestId);
});
