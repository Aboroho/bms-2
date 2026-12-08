import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { revokeSession, assertSameOrigin } from '@/backend/modules/access/application/session';
import { SESSION_COOKIE } from '@/backend/modules/access/application/session';
import { success, toErrorResponse } from '@/backend/shared/http/errors';

export async function POST(request: Request) {
  const requestId = randomUUID();
  try {
    assertSameOrigin(request);
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (token) await revokeSession(token);
    return success({ signedOut: true }, requestId);
  } catch (error) { return toErrorResponse(error, requestId); }
}
