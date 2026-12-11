import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { AppError, isPgError, mapPgError } from '../utils/errors';
import { getRequestIp, logger } from '../utils/logger';
import { sendError } from '../utils/response';

export function notFoundHandler(req: Request, res: Response): Response {
  const cleanPath = req.originalUrl ? req.originalUrl.split('?')[0] : req.path;
  return sendError(
    res,
    404,
    'NOT_FOUND',
    `Route not found: ${req.method} ${cleanPath}`
  );
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const cleanPath = req.originalUrl ? req.originalUrl.split('?')[0] : req.path;
  const ip = getRequestIp(req);

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
      code: issue.code,
    }));
    logger.warn('VALIDATION_ERROR', 'Request validation failed', {
      method: req.method,
      path: cleanPath,
      statusCode: 400,
      ip,
      actorId: req.auth?.user.id,
    });
    sendError(res, 400, 'VALIDATION_ERROR', 'Request validation failed.', details);
    return;
  }

  if (
    err instanceof SyntaxError &&
    typeof (err as SyntaxError & { status?: number }).status === 'number' &&
    (err as SyntaxError & { status?: number }).status === 400
  ) {
    logger.warn('INVALID_JSON', 'Malformed JSON request body', {
      method: req.method,
      path: cleanPath,
      statusCode: 400,
      ip,
    });
    sendError(res, 400, 'INVALID_JSON', 'Malformed JSON in request body.');
    return;
  }

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      logger.error(err.code, err.message, {
        method: req.method,
        path: cleanPath,
        statusCode: err.statusCode,
        ip,
        actorId: req.auth?.user.id,
      });
    } else if (err.statusCode === 401 || err.statusCode === 403) {
      logger.security(err.code, err.message, {
        method: req.method,
        path: cleanPath,
        statusCode: err.statusCode,
        ip,
        actorId: req.auth?.user.id,
        actorRole: req.auth?.user.role,
      });
    }
    sendError(res, err.statusCode, err.code, err.message, err.details);
    return;
  }

  if (isPgError(err)) {
    const mapped = mapPgError(err);
    logger.error(mapped.code, mapped.message, {
      method: req.method,
      path: cleanPath,
      statusCode: mapped.statusCode,
      ip,
      actorId: req.auth?.user.id,
      meta: { pgCode: err.code, constraint: err.constraint },
    });
    sendError(res, mapped.statusCode, mapped.code, mapped.message, mapped.details);
    return;
  }

  const message =
    err instanceof Error ? err.message : 'An unexpected server error occurred.';
  logger.error('UNHANDLED_ERROR', message, {
    method: req.method,
    path: cleanPath,
    statusCode: 500,
    ip,
    actorId: req.auth?.user.id,
    meta: !env.IS_PRODUCTION && err instanceof Error ? { stack: err.stack } : undefined,
  });

  sendError(
    res,
    500,
    'INTERNAL_SERVER_ERROR',
    env.IS_PRODUCTION ? 'An unexpected server error occurred.' : message
  );
}
