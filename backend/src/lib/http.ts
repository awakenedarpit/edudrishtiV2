import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { ENV } from './awsClients';

const baseHeaders = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': ENV.allowedOrigin,
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
};

export function jsonResponse(
  statusCode: number,
  body: unknown
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: baseHeaders,
    body: JSON.stringify(body),
  };
}

export function ok(data: unknown): APIGatewayProxyStructuredResultV2 {
  return jsonResponse(200, data);
}

export function created(data: unknown): APIGatewayProxyStructuredResultV2 {
  return jsonResponse(201, data);
}

export function badRequest(message: string, details?: unknown): APIGatewayProxyStructuredResultV2 {
  return jsonResponse(400, { error: 'BadRequest', message, ...(details ? { details } : {}) });
}

export function unauthorized(message = 'Unauthorized'): APIGatewayProxyStructuredResultV2 {
  return jsonResponse(401, { error: 'Unauthorized', message });
}

export function forbidden(message = 'Forbidden'): APIGatewayProxyStructuredResultV2 {
  return jsonResponse(403, { error: 'Forbidden', message });
}

export function notFound(message = 'Resource not found'): APIGatewayProxyStructuredResultV2 {
  return jsonResponse(404, { error: 'NotFound', message });
}

export function conflict(message: string): APIGatewayProxyStructuredResultV2 {
  return jsonResponse(409, { error: 'Conflict', message });
}

export function serverError(err: unknown): APIGatewayProxyStructuredResultV2 {
  console.error('Unhandled handler error:', err);
  const message = err instanceof Error ? err.message : 'Internal server error';
  return jsonResponse(500, { error: 'InternalServerError', message });
}

export function parseJsonBody<T = Record<string, unknown>>(rawBody?: string | null): T | null {
  if (!rawBody) return null;
  try {
    return JSON.parse(rawBody) as T;
  } catch {
    return null;
  }
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ED';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatBytesLabel(bytes?: number): string {
  if (!bytes || bytes <= 0) return 'PDF';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
