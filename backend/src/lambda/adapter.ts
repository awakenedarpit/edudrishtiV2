import { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { Writable } from 'node:stream';
import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyHandlerV2,
  APIGatewayProxyStructuredResultV2,
  Context,
} from 'aws-lambda';
import type { Express, Request as ExpressRequest } from 'express';
import { env } from '../config/env';
import { ensurePoolInitialized } from '../db/pool';
import { AppError } from '../utils/errors';

export interface LambdaStructuredResultV2 extends APIGatewayProxyStructuredResultV2 {
  statusCode: number;
  headers: Record<string, string | number | boolean>;
  body: string;
  isBase64Encoded: boolean;
  cookies?: string[];
  multiValueHeaders?: Record<string, string[]>;
}

function isBinaryResponse(
  contentType?: string,
  contentEncoding?: string
): boolean {
  if (contentEncoding && contentEncoding.toLowerCase() !== 'identity') {
    return true;
  }
  if (!contentType) {
    return false;
  }
  const mime = contentType.split(';')[0].trim().toLowerCase();
  if (!mime) {
    return false;
  }
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime.endsWith('+json') ||
    mime === 'application/xml' ||
    mime.endsWith('+xml') ||
    mime === 'application/javascript' ||
    mime === 'application/ecmascript' ||
    mime === 'application/x-www-form-urlencoded' ||
    mime === 'image/svg+xml'
  ) {
    return false;
  }
  return true;
}

function buildRequestUrl(event: APIGatewayProxyEventV2): string {
  const rawPath = event.rawPath || event.requestContext?.http?.path || '/';
  if (rawPath.includes('?')) {
    return rawPath;
  }

  let queryString = '';
  if (typeof event.rawQueryString === 'string' && event.rawQueryString.length > 0) {
    queryString = event.rawQueryString;
  } else if (event.queryStringParameters) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(event.queryStringParameters)) {
      if (value !== undefined) {
        params.append(key, value);
      }
    }
    queryString = params.toString();
  }

  return queryString ? `${rawPath}?${queryString}` : rawPath;
}

function normalizeHeaders(
  event: APIGatewayProxyEventV2,
  bodyBuffer: Buffer | null
): Record<string, string> {
  const headers: Record<string, string> = {};

  if (event.headers) {
    for (const [key, value] of Object.entries(event.headers)) {
      if (value !== undefined) {
        headers[key.toLowerCase()] = value;
      }
    }
  }

  if (Array.isArray(event.cookies) && event.cookies.length > 0) {
    const cookieHeader = event.cookies.join('; ');
    headers.cookie = headers.cookie
      ? `${headers.cookie}; ${cookieHeader}`
      : cookieHeader;
  }

  if (bodyBuffer !== null && !headers['transfer-encoding']) {
    headers['content-length'] = String(bodyBuffer.byteLength);
  }

  return headers;
}

/**
 * Wraps an Express 5 application as a zero-dependency AWS Lambda
 * API Gateway HTTP API v2 (PayloadFormatVersion 2.0) handler.
 */
export function createLambdaHandler(app: Express): APIGatewayProxyHandlerV2 {
  return async (
    event: APIGatewayProxyEventV2,
    context?: Context
  ): Promise<LambdaStructuredResultV2> => {
    if (context) {
      context.callbackWaitsForEmptyEventLoop = false;
    }

    const method = (event.requestContext?.http?.method || 'GET').toUpperCase();
    const rawPath = event.rawPath || event.requestContext?.http?.path || '/';
    const isHealthRoute = rawPath === '/health' || rawPath === '/api/v1/health';

    if (
      env.DATABASE_SECRET_ARN &&
      !env.DATABASE_URL &&
      method !== 'OPTIONS' &&
      !isHealthRoute
    ) {
      try {
        await ensurePoolInitialized();
      } catch (err) {
        const statusCode = err instanceof AppError ? err.statusCode : 503;
        const code = err instanceof AppError ? err.code : 'DATABASE_UNAVAILABLE';
        const message =
          err instanceof Error
            ? err.message
            : 'Database initialization failed.';
        return {
          statusCode,
          headers: { 'content-type': 'application/json; charset=utf-8' },
          body: JSON.stringify({
            success: false,
            code,
            message,
            error: message,
          }),
          isBase64Encoded: false,
        };
      }
    }

    const bodyBuffer =
      event.body !== undefined && event.body !== null
        ? Buffer.from(event.body, event.isBase64Encoded ? 'base64' : 'utf8')
        : null;

    const headers = normalizeHeaders(event, bodyBuffer);
    const sourceIp = event.requestContext?.http?.sourceIp || '127.0.0.1';
    const isHttps = headers['x-forwarded-proto'] === 'https';

    const dummySocket = Object.assign(
      new Writable({
        write(_chunk, _encoding, callback) {
          callback();
        },
      }),
      {
        remoteAddress: sourceIp,
        writable: true,
        readable: true,
        encrypted: isHttps,
        cork() {},
        uncork() {},
        destroy() {},
      }
    );

    const req = new IncomingMessage(dummySocket as unknown as Socket);
    req.method = (event.requestContext?.http?.method || 'GET').toUpperCase();
    req.url = buildRequestUrl(event);
    req.headers = headers;
    (req as ExpressRequest).apiGatewayRequestId = event.requestContext?.requestId;

    let bodyPushed = false;
    req._read = () => {
      if (bodyPushed) return;
      bodyPushed = true;
      if (bodyBuffer && bodyBuffer.length > 0) {
        req.push(bodyBuffer);
      }
      req.push(null);
    };

    const res = new ServerResponse(req);
    res.assignSocket(dummySocket as unknown as Socket);

    const chunks: Buffer[] = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    const captureChunk = (chunk: unknown, encoding?: unknown): void => {
      if (chunk === undefined || chunk === null || typeof chunk === 'function') {
        return;
      }
      if (Buffer.isBuffer(chunk)) {
        chunks.push(chunk);
      } else if (chunk instanceof Uint8Array) {
        chunks.push(Buffer.from(chunk));
      } else {
        const enc: BufferEncoding =
          typeof encoding === 'string' && Buffer.isEncoding(encoding)
            ? encoding
            : 'utf8';
        chunks.push(Buffer.from(String(chunk), enc));
      }
    };

    res.write = ((chunk: unknown, encoding?: unknown, cb?: unknown): boolean => {
      captureChunk(chunk, encoding);
      return origWrite(chunk as never, encoding as never, cb as never);
    }) as typeof res.write;

    res.end = ((
      chunk?: unknown,
      encoding?: unknown,
      cb?: unknown
    ): ServerResponse => {
      captureChunk(chunk, encoding);
      return origEnd(chunk as never, encoding as never, cb as never);
    }) as typeof res.end;

    return new Promise<LambdaStructuredResultV2>((resolve, reject) => {
      let settled = false;

      const finishHandler = () => {
        if (settled) return;
        settled = true;

        try {
          res.detachSocket(dummySocket as unknown as Socket);
        } catch {
          // Ignore socket detach errors during cleanup
        }

        const responseHeaders: Record<string, string | number | boolean> = {};
        const multiValueHeaders: Record<string, string[]> = {};
        const cookies: string[] = [];

        for (const [rawKey, rawValue] of Object.entries(res.getHeaders())) {
          if (rawValue === undefined) continue;
          const key = rawKey.toLowerCase();

          if (key === 'set-cookie') {
            const cookieList = Array.isArray(rawValue)
              ? rawValue.map(String)
              : [String(rawValue)];
            cookies.push(...cookieList);
            multiValueHeaders['set-cookie'] = cookieList;
          } else if (Array.isArray(rawValue)) {
            const values = rawValue.map(String);
            responseHeaders[key] = values.join(', ');
            multiValueHeaders[key] = values;
          } else {
            responseHeaders[key] =
              typeof rawValue === 'number' || typeof rawValue === 'boolean'
                ? rawValue
                : String(rawValue);
          }
        }

        const bodyBuf =
          chunks.length > 0 ? Buffer.concat(chunks) : Buffer.alloc(0);
        const contentType =
          typeof responseHeaders['content-type'] === 'string'
            ? responseHeaders['content-type']
            : undefined;
        const contentEncoding =
          typeof responseHeaders['content-encoding'] === 'string'
            ? responseHeaders['content-encoding']
            : undefined;

        const isBase64Encoded =
          bodyBuf.length > 0 && isBinaryResponse(contentType, contentEncoding);
        const body = isBase64Encoded
          ? bodyBuf.toString('base64')
          : bodyBuf.toString('utf8');

        resolve({
          statusCode: res.statusCode || 200,
          headers: responseHeaders,
          body,
          isBase64Encoded,
          ...(cookies.length > 0 ? { cookies } : {}),
          ...(Object.keys(multiValueHeaders).length > 0
            ? { multiValueHeaders }
            : {}),
        });
      };

      res.once('finish', finishHandler);
      res.once('error', (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      });
      req.once('error', (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      });

      try {
        app(req, res);
      } catch (err) {
        if (!settled) {
          settled = true;
          reject(err);
        }
      }
    });
  };
}
