export interface ApiSuccess<T> {
  data: T;
  meta?: {
    requestId?: string;
    page?: number;
    perPage?: number;
    totalItems?: number;
    totalPages?: number;
    sort?: string;
    direction?: "asc" | "desc";
  };
}

export interface ApiFailure {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string | string[]>;
    details?: unknown;
    requestId?: string;
  };
}
