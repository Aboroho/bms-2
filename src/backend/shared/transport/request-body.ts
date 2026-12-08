import { ApiHttpError } from "./api-handler";

/** Read a bounded UTF-8 body without buffering an unbounded request into memory. */
export async function readUtf8Body(request: Request, maxBytes: number): Promise<string> {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > maxBytes) {
    throw new ApiHttpError(413, "REQUEST_TOO_LARGE", "The request body is too large.");
  }

  const reader = request.body?.getReader();
  if (!reader) throw new ApiHttpError(400, "MALFORMED_JSON", "The request body must contain valid JSON.");

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new ApiHttpError(413, "REQUEST_TOO_LARGE", "The request body is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), totalBytes).toString("utf8");
}
