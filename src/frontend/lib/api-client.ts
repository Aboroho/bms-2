export type ApiError = Error & { status?: number; code?: string; fields?: Record<string, string[]> };
export type ApiPage<T> = { data: T; meta: { page: number; perPage: number; totalItems: number; totalPages: number; [key: string]: unknown } };

async function request<T>(path: string, init: RequestInit = {}): Promise<{ data: T; meta?: ApiPage<T>['meta'] }> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body && !(typeof FormData !== 'undefined' && init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const method = (init.method ?? 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !headers.has('Idempotency-Key')) headers.set('Idempotency-Key', crypto.randomUUID());
  const url = path.startsWith('/api/v1/') ? path : `/api/v1/${path.replace(/^\//, '')}`;
  const response = await fetch(url, { ...init, headers, credentials: 'same-origin', cache: 'no-store' });
  const payload = await response.json().catch(() => null) as { data?: T; meta?: ApiPage<T>['meta']; error?: { message?: string; code?: string; fields?: Record<string, string[]> } } | null;
  if (!response.ok) {
    const error = new Error(payload?.error?.message ?? 'The request could not be completed.') as ApiError;
    error.status = response.status; error.code = payload?.error?.code; error.fields = payload?.error?.fields;
    throw error;
  }
  return { data: payload?.data as T, meta: payload?.meta };
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> { return (await request<T>(path, init)).data; }
export async function apiFetchPage<T, M extends object = Record<string, never>>(path: string, init: RequestInit = {}): Promise<ApiPage<T[]> & { meta: ApiPage<T[]>['meta'] & M }> {
  const response = await request<T[]>(path, init);
  const fallback = { page: 1, perPage: response.data.length, totalItems: response.data.length, totalPages: 1 };
  return { data: response.data, meta: { ...fallback, ...response.meta } as ApiPage<T[]>['meta'] & M };
}
