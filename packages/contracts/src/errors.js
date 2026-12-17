export class AppError extends Error {
  constructor(statusCode, code, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function badRequest(message, details) {
  return new AppError(400, 'INVALID_REQUEST', message, details);
}

export function notFound(message, details) {
  return new AppError(404, 'NOT_FOUND', message, details);
}

export function conflict(message, details) {
  return new AppError(409, 'CONFLICT', message, details);
}

export function payloadTooLarge(message, details) {
  return new AppError(413, 'LIMIT_EXCEEDED', message, details);
}

export function unsafePath(message, details) {
  return new AppError(422, 'UNSAFE_PATH', message, details);
}

export function serviceUnavailable(message, details) {
  return new AppError(503, 'SERVICE_UNAVAILABLE', message, details);
}
