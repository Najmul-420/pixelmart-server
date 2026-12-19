export class ApiError extends Error {
  statusCode: number;
  errors?: unknown;

  constructor(statusCode: number, message: string, errors?: unknown) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.errors = errors;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

export const badRequest = (message: string, errors?: unknown) => new ApiError(400, message, errors);
export const unauthorized = (message = "Authentication required. Please sign in.") => new ApiError(401, message);
export const forbidden = (message = "You do not have permission to perform this action.") => new ApiError(403, message);
export const notFound = (message = "Resource not found.") => new ApiError(404, message);
export const conflict = (message: string) => new ApiError(409, message);
