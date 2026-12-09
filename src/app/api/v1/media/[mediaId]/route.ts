import { randomUUID } from 'node:crypto';
import { db } from '@/backend/infrastructure/database/client';
import { assertSameOrigin, requireUser } from '@/backend/modules/access/application/session';
import { AppError, success, toErrorResponse } from '@/backend/shared/http/errors';

type Params = { params: Promise<{ mediaId: string }> };

export async function GET(_request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    await requireUser('products.view'); const { mediaId } = await params;
    const rows = await db.$queryRaw<Array<{ file_name: string; mime_type: string; size_bytes: number; sha256: string; content: Uint8Array }>>`SELECT file_name, mime_type, size_bytes, sha256, content FROM media_assets WHERE public_id = ${mediaId} LIMIT 1`;
    const media = rows[0]; if (!media) throw new AppError(404, 'MEDIA_NOT_FOUND', 'Image not found.');
    const fileName = encodeURIComponent(media.file_name).replaceAll('%20', '_');
    const body = new ArrayBuffer(media.content.byteLength); new Uint8Array(body).set(media.content);
    return new Response(body, { headers: { 'Content-Type': media.mime_type, 'Content-Length': String(media.size_bytes), 'Content-Disposition': `inline; filename*=UTF-8''${fileName}`, 'Cache-Control': 'private, max-age=3600', 'ETag': `"${media.sha256}"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  } catch (error) { return toErrorResponse(error, requestId); }
}

export async function DELETE(request: Request, { params }: Params) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request); const user = await requireUser('products.edit'); const { mediaId } = await params;
    await db.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: number; file_name: string }>>`SELECT id, file_name FROM media_assets WHERE public_id = ${mediaId} FOR UPDATE`;
      const media = rows[0]; if (!media) throw new AppError(404, 'MEDIA_NOT_FOUND', 'Image not found.');
      const [products, variants] = await Promise.all([
        tx.product.count({ where: { imageUrl: { contains: mediaId } } }),
        tx.productVariant.count({ where: { imageUrl: { contains: mediaId } } }),
      ]);
      if (products + variants > 0) throw new AppError(409, 'MEDIA_IN_USE', 'Images referenced by products or variants cannot be deleted. Remove all references first.');
      await tx.$executeRaw`DELETE FROM media_assets WHERE id = ${media.id}`;
      await tx.activityLog.create({ data: { actorId: user.id, action: 'catalog.media_deleted', module: 'catalog', referenceType: 'media', referenceId: mediaId, requestId, beforeJson: { fileName: media.file_name } } });
    }, { isolationLevel: 'Serializable' });
    return success({ id: mediaId, deleted: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
