import { randomUUID } from 'node:crypto';
import { requireUser } from '@/backend/modules/access/application/session';
import { success, toErrorResponse } from '@/backend/shared/http/errors';

export async function GET() {
  const requestId = randomUUID();
  try { return success(await requireUser(), requestId); }
  catch (error) { return toErrorResponse(error, requestId); }
}
