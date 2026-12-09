import { DomainError } from '@/backend/shared/domain/errors';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string[]>,
    public readonly details?: unknown,
  ) { super(message); this.name = 'AppError'; }
}

export function toErrorResponse(error: unknown, requestId: string) {
  const known = error instanceof AppError;
  const domain = error instanceof DomainError;
  const databaseCode = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  const databaseConflict = ['P2002', 'P2003', 'P2034'].includes(databaseCode);
  const status = known ? error.status : domain ? (['INSUFFICIENT_AVAILABLE_STOCK', 'NEGATIVE_STOCK_OVERRIDE_REQUIRED'].includes(error.code) ? 409 : 422) : databaseConflict ? 409 : 500;
  return Response.json({ error: {
    code: known || domain ? error.code : databaseConflict ? 'DATABASE_CONFLICT' : 'INTERNAL_SERVER_ERROR',
    message: known || domain ? error.message : databaseConflict ? 'This change conflicts with an existing record or concurrent operation.' : 'An unexpected server error occurred.',
    ...(known && error.fields ? { fields: error.fields } : {}),
    ...((known || domain) && error.details ? { details: error.details } : {}),
    requestId,
  } }, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function success<T>(data: T, requestId: string, status = 200) {
  return Response.json({ data, meta: { requestId } }, { status, headers: { 'Cache-Control': 'no-store' } });
}
