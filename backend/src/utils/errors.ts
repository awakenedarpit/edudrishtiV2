export interface PgLikeError {
  code?: string;
  detail?: string;
  constraint?: string;
  table?: string;
  column?: string;
  message: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode = 500,
    code = 'INTERNAL_SERVER_ERROR',
    details?: unknown,
    isOperational = true
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Bad request.', code = 'BAD_REQUEST', details?: unknown) {
    super(message, 400, code, details);
  }
}

export class ValidationError extends AppError {
  constructor(
    message = 'Request validation failed.',
    details?: unknown,
    code = 'VALIDATION_ERROR'
  ) {
    super(message, 400, code, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(
    message = 'Authentication is required.',
    code = 'UNAUTHORIZED',
    details?: unknown
  ) {
    super(message, 401, code, details);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = 'You are not authorized to perform this action.',
    code = 'FORBIDDEN',
    details?: unknown
  ) {
    super(message, 403, code, details);
  }
}

export class NotFoundError extends AppError {
  constructor(
    message = 'Requested resource was not found.',
    code = 'NOT_FOUND',
    details?: unknown
  ) {
    super(message, 404, code, details);
  }
}

export class ConflictError extends AppError {
  constructor(
    message = 'Resource conflict.',
    code = 'CONFLICT',
    details?: unknown
  ) {
    super(message, 409, code, details);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(
    message = 'Too many requests. Please try again later.',
    code = 'TOO_MANY_REQUESTS',
    details?: unknown
  ) {
    super(message, 429, code, details);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(
    message = 'Service temporarily unavailable.',
    code = 'SERVICE_UNAVAILABLE',
    details?: unknown
  ) {
    super(message, 503, code, details);
  }
}

export class InternalServerError extends AppError {
  constructor(
    message = 'An unexpected server error occurred.',
    code = 'INTERNAL_SERVER_ERROR',
    details?: unknown
  ) {
    super(message, 500, code, details, false);
  }
}

export function isPgError(err: unknown): err is PgLikeError {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as Record<string, unknown>;
  return typeof candidate.code === 'string' && /^[0-9A-Z]{5}$/.test(candidate.code);
}

export function mapPgError(err: PgLikeError): AppError {
  switch (err.code) {
    case '23505':
      return new ConflictError(
        'A record with the same unique identifier already exists.',
        'DUPLICATE_RESOURCE',
        err.constraint ? { constraint: err.constraint } : undefined
      );
    case '23503':
      return new BadRequestError(
        'Referenced resource does not exist.',
        'FOREIGN_KEY_VIOLATION',
        err.constraint ? { constraint: err.constraint } : undefined
      );
    case '23502':
      return new BadRequestError(
        'A required database field is missing.',
        'MISSING_REQUIRED_FIELD',
        err.column ? { column: err.column } : undefined
      );
    case '23514':
      return new BadRequestError(
        'Submitted value violates a field constraint.',
        'CHECK_CONSTRAINT_VIOLATION',
        err.constraint ? { constraint: err.constraint } : undefined
      );
    case '22P02':
      return new BadRequestError(
        'Invalid input syntax for field type.',
        'INVALID_INPUT_SYNTAX'
      );
    case '57P01':
    case '57P02':
    case '57P03':
    case '08000':
    case '08003':
    case '08006':
      return new ServiceUnavailableError(
        'Database connection is temporarily unavailable.',
        'DATABASE_UNAVAILABLE'
      );
    default:
      return new InternalServerError('Database operation failed.');
  }
}
