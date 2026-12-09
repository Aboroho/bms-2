import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { AppError } from "./errors";

export async function api<T>(request: NextRequest, handler: () => Promise<T>, status = 200) {
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  try {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      const origin = request.headers.get("origin");
      if (origin && new URL(origin).host !== request.headers.get("host")) {
        return NextResponse.json({ error: { code: "INVALID_ORIGIN", message: "Request origin is not allowed.", requestId } }, { status: 403 });
      }
    }
    const result = await handler();
    if (result && typeof result === "object" && "data" in result && "meta" in result) {
      const payload = result as { data: unknown; meta: Record<string, unknown> };
      return NextResponse.json({ data: payload.data, meta: { ...payload.meta, requestId } }, { status });
    }
    return NextResponse.json({ data: result, meta: { requestId } }, { status });
  } catch (error) {
    if (error instanceof AppError) return NextResponse.json({ error: { code: error.code, message: error.message, details: error.details, requestId } }, { status: error.status });
    if (error instanceof ZodError) return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Check the submitted fields.", fields: error.issues, requestId } }, { status: 422 });
    if (error instanceof SyntaxError) return NextResponse.json({ error: { code: "INVALID_JSON", message: "Request body must be valid JSON.", requestId } }, { status: 400 });
    console.error("API request failed", { requestId, error });
    return NextResponse.json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again.", requestId } }, { status: 500 });
  }
}
export async function bodyOf<T>(request: NextRequest, schema: { parse: (value: unknown) => T }): Promise<T> {
  return schema.parse(await request.json());
}
