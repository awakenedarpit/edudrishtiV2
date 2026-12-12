import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { sendError } from '../utils/response';

export interface ValidatedRequestData {
  body?: unknown;
  query?: unknown;
  params?: unknown;
}

declare global {
  namespace Express {
    interface Request {
      validated?: ValidatedRequestData;
    }
  }
}

export interface ValidationSchemas<
  TBody extends z.ZodType = z.ZodType,
  TQuery extends z.ZodType = z.ZodType,
  TParams extends z.ZodType = z.ZodType,
> {
  body?: TBody;
  query?: TQuery;
  params?: TParams;
}

function formatZodIssues(error: z.ZodError) {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
    code: issue.code,
  }));
}

export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const validated: ValidatedRequestData = { ...(req.validated || {}) };

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params ?? {});
      if (!result.success) {
        sendError(
          res,
          400,
          'VALIDATION_ERROR',
          'Invalid route parameters.',
          formatZodIssues(result.error)
        );
        return;
      }
      validated.params = result.data;
      if (result.data && typeof result.data === 'object') {
        Object.assign(req.params, result.data);
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query ?? {});
      if (!result.success) {
        sendError(
          res,
          400,
          'VALIDATION_ERROR',
          'Invalid query parameters.',
          formatZodIssues(result.error)
        );
        return;
      }
      validated.query = result.data;
    }

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body ?? {});
      if (!result.success) {
        const issues = formatZodIssues(result.error);
        const firstIssue = issues[0];
        const message = firstIssue?.message
          ? firstIssue.path
            ? `${firstIssue.path}: ${firstIssue.message}`
            : firstIssue.message
          : 'Invalid request body.';
        sendError(
          res,
          400,
          'VALIDATION_ERROR',
          message,
          issues
        );
        return;
      }
      validated.body = result.data;
      req.body = result.data;
    }

    req.validated = validated;
    res.locals.validated = validated;
    next();
  };
}

export function validateBody<T extends z.ZodType>(schema: T): RequestHandler {
  return validate({ body: schema });
}

export function validateQuery<T extends z.ZodType>(schema: T): RequestHandler {
  return validate({ query: schema });
}

export function validateParams<T extends z.ZodType>(schema: T): RequestHandler {
  return validate({ params: schema });
}
