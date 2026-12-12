import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { getRequestIp } from '../utils/logger';
import { sendError } from '../utils/response';

export interface SlidingWindowRateLimitOptions {
  windowMs: number;
  max: number;
  keyPrefix?: string;
  message?: string;
  keyGenerator?: (req: Request) => string;
}

export interface RateLimiterMiddleware extends RequestHandler {
  reset: () => void;
}

const activeLimiters = new Set<RateLimiterMiddleware>();

/**
 * Creates an in-memory sliding-window rate limiter middleware.
 * Returns HTTP 429 with error code `RATE_LIMIT_EXCEEDED` when exceeded.
 */
export function createSlidingWindowRateLimiter(
  options: SlidingWindowRateLimitOptions
): RateLimiterMiddleware {
  const buckets = new Map<string, number[]>();
  const windowMs = Math.max(1000, options.windowMs);
  const max = Math.max(1, options.max);
  const keyPrefix = options.keyPrefix || 'rl';
  const message =
    options.message || 'Rate limit exceeded. Please wait before sending more requests.';

  const middleware: RateLimiterMiddleware = ((
    req: Request,
    res: Response,
    next: NextFunction
  ): void => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const rawKey = options.keyGenerator
      ? options.keyGenerator(req)
      : req.auth?.user.id || getRequestIp(req) || 'anonymous';
    const key = `${keyPrefix}:${rawKey}`;

    const existing = buckets.get(key) ?? [];
    const activeTimestamps = existing.filter((ts) => ts > cutoff);

    if (activeTimestamps.length >= max) {
      const oldestActive = activeTimestamps[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldestActive + windowMs - now) / 1000));
      buckets.set(key, activeTimestamps);
      res.setHeader('Retry-After', String(retryAfterSec));
      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', '0');
      sendError(res, 429, 'RATE_LIMIT_EXCEEDED', message, {
        retryAfterSeconds: retryAfterSec,
        limit: max,
        windowMs,
      });
      return;
    }

    activeTimestamps.push(now);
    buckets.set(key, activeTimestamps);

    // Opportunistic cleanup to keep bucket map bounded
    if (buckets.size > 5000) {
      for (const [entryKey, timestamps] of buckets.entries()) {
        if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= cutoff) {
          buckets.delete(entryKey);
        }
      }
    }

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - activeTimestamps.length)));
    next();
  }) as RateLimiterMiddleware;

  middleware.reset = () => {
    buckets.clear();
  };

  activeLimiters.add(middleware);
  return middleware;
}

export function resetAllRateLimitersForTests(): void {
  for (const limiter of activeLimiters) {
    limiter.reset();
  }
}
