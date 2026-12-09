import { createHash, randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';
import { sniffSupportedImage } from '@/backend/modules/catalog/domain/media';

const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const user = await requireUser();
    if (!user.permissions.includes('products.create') && !user.permissions.includes('products.edit')) throw new AppError(403, 'FORBIDDEN', 'Product create or edit permission is required to upload images.');
    const contentLength = Number(request.headers.get('content-length') ?? 0);
    if (contentLength > MAX_BYTES + 128 * 1024) throw new AppError(413, 'IMAGE_SIZE_INVALID', 'The upload request exceeds the 5 MB image limit.');
    const form = await request.formData(); const file = form.get('file');
    if (!(file instanceof File)) throw new AppError(422, 'IMAGE_REQUIRED', 'Choose a JPG, PNG, or WebP image to upload.');
    if (file.size < 1 || file.size > MAX_BYTES) throw new AppError(422, 'IMAGE_SIZE_INVALID', 'Images must be between 1 byte and 5 MB.');
    const bytes = new Uint8Array(await file.arrayBuffer()); const mimeType = sniffSupportedImage(bytes, file.type || undefined);
    if (!mimeType) throw new AppError(422, 'IMAGE_CONTENT_INVALID', 'The file content must be a valid JPG, PNG, or WebP image and match its declared MIME type.');
    const fileName = file.name.replace(/[\\/\u0000-\u001f\u007f]/g, '_').trim().slice(-255) || `upload.${mimeType === 'image/jpeg' ? 'jpg' : mimeType.slice(6)}`;
    const id = randomUUID().replaceAll('-', '').slice(0, 30); const digest = createHash('sha256').update(bytes).digest('hex');
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`INSERT INTO media_assets (public_id, file_name, mime_type, size_bytes, sha256, content, uploaded_by_id, created_at) VALUES (${id}, ${fileName}, ${mimeType}, ${bytes.byteLength}, ${digest}, ${bytes}, ${user.id}, CURRENT_TIMESTAMP(3))`;
      await tx.activityLog.create({ data: { actorId: user.id, action: 'catalog.media_uploaded', module: 'catalog', referenceType: 'media', referenceId: id, requestId, afterJson: { fileName, mimeType, sizeBytes: bytes.byteLength, sha256: digest } } });
    });
    return success({ id, fileName, mimeType, sizeBytes: bytes.byteLength, url: `/api/v1/media/${id}` }, requestId, 201);
  } catch (error) { return toErrorResponse(error, requestId); }
}
