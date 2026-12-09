import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';
import { validateExternalImageUrl } from '@/backend/modules/catalog/domain/media';

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const user = await requireUser();
    if (!user.permissions.includes('products.create') && !user.permissions.includes('products.edit')) throw new AppError(403, 'FORBIDDEN', 'Product create or edit permission is required.');
    const parsed = z.object({ url: z.string().trim().min(1).max(2048) }).strict().safeParse(await request.json());
    if (!parsed.success) throw new AppError(422, 'VALIDATION_ERROR', 'Provide an image URL.');
    let url: string;
    try { url = await validateExternalImageUrl(parsed.data.url); }
    catch (error) { throw new AppError(422, 'INVALID_IMAGE_URL', error instanceof Error ? error.message : 'The image URL is invalid.'); }
    return success({ url, validated: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
