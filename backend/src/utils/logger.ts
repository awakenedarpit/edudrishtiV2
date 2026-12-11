import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';

declare global {
  namespace Express {
    interface Request {
      apiGatewayRequestId?: string;
      requestId?: string;
    }
  }
}

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'SECURITY';

export interface LogContext {
  actorId?: string;
  actorRole?: string;
  method?: string;
  path?: string;
  statusCode?: number;
  durationMs?: number;
  ip?: string;
  requestId?: string;
  meta?: Record<string, unknown>;
}

export interface StructuredLogEntry extends LogContext {
  timestamp: string;
  level: LogLevel;
  event: string;
  message: string;
}

const SENSITIVE_KEY_PATTERN =
  /(password|passcode|secret|token|authorization|cookie|hash|credential|database_url|connectionstring|private_key|access_key)/i;

function sanitizeString(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi, 'Bearer [REDACTED]')
    .replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, 'postgresql://[REDACTED]@');
}

export function redactLogValue(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return sanitizeString(value);
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeString(value.message),
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactLogValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redactLogValue(val, depth + 1);
      }
    }
    return out;
  }
  return value;
}

class AppLogger {
  private write(
    level: LogLevel,
    event: string,
    message: string,
    context: LogContext = {}
  ): StructuredLogEntry {
    const sanitizedMeta = context.meta
      ? (redactLogValue(context.meta) as Record<string, unknown>)
      : undefined;

    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      level,
      event,
      message: sanitizeString(message),
      ...(context.requestId ? { requestId: context.requestId } : {}),
      ...(context.actorId ? { actorId: context.actorId } : {}),
      ...(context.actorRole ? { actorRole: context.actorRole } : {}),
      ...(context.method ? { method: context.method } : {}),
      ...(context.path ? { path: context.path } : {}),
      ...(typeof context.statusCode === 'number'
        ? { statusCode: context.statusCode }
        : {}),
      ...(typeof context.durationMs === 'number'
        ? { durationMs: context.durationMs }
        : {}),
      ...(context.ip ? { ip: context.ip } : {}),
      ...(sanitizedMeta && Object.keys(sanitizedMeta).length > 0
        ? { meta: sanitizedMeta }
        : {}),
    };

    const line = JSON.stringify(entry);
    if (level === 'ERROR') {
      console.error(line);
    } else if (level === 'WARN' || level === 'SECURITY') {
      console.warn(line);
    } else if (level !== 'DEBUG' || !env.IS_PRODUCTION) {
      console.log(line);
    }

    return entry;
  }

  public debug(event: string, message: string, context?: LogContext): StructuredLogEntry {
    return this.write('DEBUG', event, message, context);
  }

  public info(event: string, message: string, context?: LogContext): StructuredLogEntry {
    return this.write('INFO', event, message, context);
  }

  public warn(event: string, message: string, context?: LogContext): StructuredLogEntry {
    return this.write('WARN', event, message, context);
  }

  public error(event: string, message: string, context?: LogContext): StructuredLogEntry {
    return this.write('ERROR', event, message, context);
  }

  public security(event: string, message: string, context?: LogContext): StructuredLogEntry {
    return this.write('SECURITY', event, message, context);
  }
}

export const logger = new AppLogger();

export function getRequestIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

function firstHeaderValue(val: string | string[] | undefined): string | undefined {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed || undefined;
  }
  if (Array.isArray(val) && val.length > 0) {
    const trimmed = String(val[0]).trim();
    return trimmed || undefined;
  }
  return undefined;
}

export function resolveRequestId(req: Request): string {
  return (
    req.requestId ||
    firstHeaderValue(req.headers['x-request-id']) ||
    firstHeaderValue(req.headers['x-amzn-trace-id']) ||
    req.apiGatewayRequestId ||
    randomUUID()
  );
}

export function requestLoggerMiddleware(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const start = Date.now();
  const path = req.originalUrl ? req.originalUrl.split('?')[0] : req.path;
  const requestId = resolveRequestId(req);
  req.requestId = requestId;

  res.on('finish', () => {
    const durationMs = Date.now() - start;
    const statusCode = res.statusCode;
    const level: LogLevel =
      statusCode >= 500 ? 'ERROR' : statusCode >= 400 ? 'WARN' : 'INFO';

    const context: LogContext = {
      requestId,
      method: req.method,
      path,
      statusCode,
      durationMs,
      ip: getRequestIp(req),
      actorId: req.auth?.user.id,
      actorRole: req.auth?.user.role,
    };

    if (level === 'ERROR') {
      logger.error('HTTP_REQUEST', `${req.method} ${path} -> ${statusCode}`, context);
    } else if (level === 'WARN') {
      logger.warn('HTTP_REQUEST', `${req.method} ${path} -> ${statusCode}`, context);
    } else {
      logger.info('HTTP_REQUEST', `${req.method} ${path} -> ${statusCode}`, context);
    }
  });

  next();
}
