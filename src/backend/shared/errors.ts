export class AppError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string, public readonly details?: unknown) { super(message); this.name = "AppError"; }
}
export const badRequest = (message: string, details?: unknown) => new AppError(400, "INVALID_REQUEST", message, details);
export const unauthorized = () => new AppError(401, "UNAUTHENTICATED", "Sign in to continue.");
export const forbidden = () => new AppError(403, "FORBIDDEN", "You do not have permission to perform this action.");
export const notFound = () => new AppError(404, "NOT_FOUND", "The requested record was not found.");
export const conflict = (message: string, details?: unknown) => new AppError(409, "BUSINESS_CONFLICT", message, details);
export const validationError = (message: string, details?: unknown) => new AppError(422, "VALIDATION_ERROR", message, details);
