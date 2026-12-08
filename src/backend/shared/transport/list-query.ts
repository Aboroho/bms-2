import { z } from "zod";
import { ApiHttpError } from "./api-handler";

export interface ListQuery {
  page: number;
  perPage: 10 | 25 | 50 | 100;
  search?: string;
  sort: string;
  direction: "asc" | "desc";
}

export function parseListQuery(request: Request, sortableFields: readonly string[]): ListQuery {
  const url = new URL(request.url);
  const raw = {
    page: url.searchParams.get("page") ?? undefined,
    perPage: url.searchParams.get("perPage") ?? undefined,
    search: url.searchParams.get("search") ?? undefined,
    sort: url.searchParams.get("sort") ?? undefined,
    direction: url.searchParams.get("direction") ?? undefined,
  };
  const schema = z.object({
    page: z.string().regex(/^\d+$/).default("1").transform(Number).pipe(z.number().int().min(1).max(1_000_000)),
    perPage: z.enum(["10", "25", "50", "100"]).default("25").transform(Number),
    search: z.string().trim().max(100).optional(),
    sort: z.string().default(sortableFields[0] ?? "createdAt").refine((value) => sortableFields.includes(value)),
    direction: z.enum(["asc", "desc"]).default("desc"),
  });
  const result = schema.safeParse(raw);
  if (!result.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      const key = issue.path[0]?.toString() ?? "_query";
      (fields[key] ??= []).push(issue.message);
    }
    throw new ApiHttpError(400, "INVALID_QUERY", "One or more query parameters are invalid.", fields);
  }
  return result.data as ListQuery;
}
