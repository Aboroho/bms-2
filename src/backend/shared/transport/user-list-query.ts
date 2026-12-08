import { z } from "zod";
import { ApiHttpError } from "./api-handler";
import { parseListQuery } from "./list-query";
import type { UserListQuery } from "@/backend/modules/access-control/application/user-query-service";

const filtersSchema = z.object({
  status: z.enum(["active", "inactive"]).optional(),
  rolePublicId: z.string().min(1).max(26).optional(),
  storePublicId: z.string().min(1).max(26).optional(),
});

export function parseUserListQuery(request: Request): UserListQuery {
  const url = new URL(request.url);
  const query = parseListQuery(request, ["createdAt", "name", "lastLoginAt"]);
  const filters = filtersSchema.safeParse({
    status: url.searchParams.get("status") ?? undefined,
    rolePublicId: url.searchParams.get("roleId") ?? undefined,
    storePublicId: url.searchParams.get("storeId") ?? undefined,
  });
  if (!filters.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of filters.error.issues) {
      const key = issue.path[0]?.toString() ?? "_query";
      (fields[key] ??= []).push(issue.message);
    }
    throw new ApiHttpError(400, "INVALID_QUERY", "One or more filters are invalid.", fields);
  }
  return { ...query, ...filters.data };
}
