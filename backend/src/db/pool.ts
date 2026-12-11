import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { env, type DatabaseSslMode } from '../config/env';
import { ServiceUnavailableError } from '../utils/errors';
import { logger } from '../utils/logger';
import {
  invalidateDatabaseSecretCache,
  resolveDatabaseUrlFromSecretsManager,
} from './secrets';

const TRANSIENT_MAX_RETRIES = 2;
const TRANSIENT_BASE_DELAY_MS = 75;

let sharedPool: Pool | null = null;
let poolInitPromise: Promise<Pool> | null = null;

function sanitizeDbErrorMessage(message: string): string {
  return message.replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, 'postgresql://[REDACTED]@');
}

function parseConnectionSslAndHost(connectionString: string): {
  urlSslMode?: string;
  isLocalHost: boolean;
} {
  try {
    const parsed = new URL(connectionString);
    const urlSslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    const hostname = parsed.hostname.toLowerCase();
    const isLocalHost =
      hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
    return { urlSslMode, isLocalHost };
  } catch {
    const match = connectionString.match(/sslmode=([a-z0-9_-]+)/i);
    const urlSslMode = match ? match[1].toLowerCase() : undefined;
    const isLocalHost = /(localhost|127\.0\.0\.1|::1)/i.test(connectionString);
    return { urlSslMode, isLocalHost };
  }
}

export function resolveSslOption(
  connectionString: string,
  sslModeOverride?: DatabaseSslMode
): { rejectUnauthorized: boolean } | undefined {
  const { urlSslMode, isLocalHost } = parseConnectionSslAndHost(connectionString);

  let effectiveMode: DatabaseSslMode;
  if (sslModeOverride) {
    effectiveMode = sslModeOverride;
  } else if (env.DATABASE_SSL_EXPLICIT) {
    effectiveMode = env.DATABASE_SSL;
  } else if (urlSslMode === 'disable') {
    effectiveMode = 'disable';
  } else if (isLocalHost && !urlSslMode && !env.IS_LAMBDA) {
    effectiveMode = 'disable';
  } else {
    effectiveMode = env.DATABASE_SSL;
  }

  if (effectiveMode === 'disable') {
    return undefined;
  }

  if (effectiveMode === 'verify-full' || effectiveMode === 'verify-ca') {
    return { rejectUnauthorized: true };
  }

  // effectiveMode === 'require'
  if (urlSslMode === 'verify-full') {
    return { rejectUnauthorized: true };
  }

  return { rejectUnauthorized: false };
}

export function createPool(connectionString: string, max = 10): Pool {
  if (!connectionString) {
    throw new ServiceUnavailableError(
      'DATABASE_URL is not configured for PostgreSQL access.',
      'DATABASE_NOT_CONFIGURED'
    );
  }

  const pool = new Pool({
    connectionString,
    ssl: resolveSslOption(connectionString),
    max,
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: env.DATABASE_CONNECTION_TIMEOUT,
    statement_timeout: env.DATABASE_STATEMENT_TIMEOUT,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  });

  // Prevent unhandled error events from Neon idle disconnects from crashing Node.
  pool.on('error', (err: Error) => {
    logger.warn('DB_POOL_IDLE_ERROR', 'Unexpected PostgreSQL pool client error', {
      meta: { error: sanitizeDbErrorMessage(err.message) },
    });
  });

  // Also attach an error handler per checked-out/newly connected client so
  // TLS ECONNRESET mid-query cannot crash the process with an unhandled 'error' event.
  const trackedClients = new WeakSet<PoolClient>();
  pool.on('connect', (client: PoolClient) => {
    if (!trackedClients.has(client)) {
      trackedClients.add(client);
      client.on('error', (err: Error) => {
        logger.warn('DB_CLIENT_ERROR', 'PostgreSQL client socket error', {
          meta: { error: sanitizeDbErrorMessage(err.message) },
        });
      });
    }
  });

  return pool;
}

export function isTransientConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';

  // Never retry auth, syntax, constraint, or validation errors
  if (
    code === '28P01' ||
    code === '28000' ||
    code.startsWith('22') ||
    code.startsWith('23') ||
    code.startsWith('42')
  ) {
    return false;
  }

  const msg = 'message' in err ? String((err as { message?: unknown }).message || '') : '';
  return (
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ETIMEDOUT' ||
    code === '57P01' ||
    code === '57P03' ||
    /ECONNRESET|EPIPE|ETIMEDOUT|Connection terminated unexpectedly|Client has encountered a connection error|Endpoint is starting|compute.*starting|timeout exceeded when trying to connect/i.test(
      msg
    )
  );
}

function isAuthFailureError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  return code === '28P01';
}

async function handleDatabaseAuthFailure(err: unknown): Promise<void> {
  if (!isAuthFailureError(err)) return;
  invalidateDatabaseSecretCache(env.DATABASE_SECRET_ARN || undefined);
  if (env.DATABASE_SECRET_ARN && !env.DATABASE_URL) {
    await closePool();
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getBackoffDelayMs(attempt: number): number {
  const jitter = Math.floor(Math.random() * 25);
  return TRANSIENT_BASE_DELAY_MS * 2 ** attempt + jitter;
}

export async function ensurePoolInitialized(): Promise<Pool> {
  if (sharedPool) {
    return sharedPool;
  }
  if (poolInitPromise) {
    return poolInitPromise;
  }

  poolInitPromise = (async () => {
    const connectionString = env.DATABASE_URL
      ? env.DATABASE_URL
      : env.DATABASE_SECRET_ARN
        ? await resolveDatabaseUrlFromSecretsManager()
        : '';

    if (!connectionString) {
      throw new ServiceUnavailableError(
        'DATABASE_URL is not configured for PostgreSQL access.',
        'DATABASE_NOT_CONFIGURED'
      );
    }

    const maxConnections = env.DB_POOL_MAX ?? (env.IS_LAMBDA ? 2 : 10);
    sharedPool = createPool(connectionString, maxConnections);
    return sharedPool;
  })();

  try {
    return await poolInitPromise;
  } finally {
    poolInitPromise = null;
  }
}

export function getPool(): Pool {
  if (!sharedPool) {
    if (!env.DATABASE_URL) {
      throw new ServiceUnavailableError(
        'Database pool is not initialized yet. Await ensurePoolInitialized() when using DATABASE_SECRET_ARN.',
        'DATABASE_NOT_CONFIGURED'
      );
    }
    const maxConnections = env.DB_POOL_MAX ?? (env.IS_LAMBDA ? 2 : 10);
    sharedPool = createPool(env.DATABASE_URL, maxConnections);
  }
  return sharedPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  const pool = await ensurePoolInitialized();
  let attempt = 0;

  while (true) {
    try {
      return await pool.query<T>(text, params);
    } catch (err) {
      await handleDatabaseAuthFailure(err);

      if (attempt < TRANSIENT_MAX_RETRIES && isTransientConnectionError(err)) {
        const delayMs = getBackoffDelayMs(attempt);
        attempt += 1;
        logger.warn(
          'DB_QUERY_RETRY',
          `Retrying PostgreSQL query (attempt ${attempt}/${TRANSIENT_MAX_RETRIES}) after transient connection error`,
          {
            meta: {
              delayMs,
              error: sanitizeDbErrorMessage(
                err instanceof Error ? err.message : String(err)
              ),
            },
          }
        );
        await sleep(delayMs);
        continue;
      }

      throw err;
    }
  }
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const pool = await ensurePoolInitialized();
  let client: PoolClient | null = null;
  let attempt = 0;

  while (true) {
    let candidate: PoolClient | null = null;
    try {
      candidate = await pool.connect();
      await candidate.query('BEGIN');
      client = candidate;
      break;
    } catch (err) {
      if (candidate) {
        try {
          candidate.release(true);
        } catch {
          // Ignore release errors on broken socket
        }
      }
      await handleDatabaseAuthFailure(err);

      if (attempt < TRANSIENT_MAX_RETRIES && isTransientConnectionError(err)) {
        const delayMs = getBackoffDelayMs(attempt);
        attempt += 1;
        logger.warn(
          'DB_TX_CONNECT_RETRY',
          `Retrying PostgreSQL transaction connect (attempt ${attempt}/${TRANSIENT_MAX_RETRIES}) after transient error`,
          {
            meta: {
              delayMs,
              error: sanitizeDbErrorMessage(
                err instanceof Error ? err.message : String(err)
              ),
            },
          }
        );
        await sleep(delayMs);
        continue;
      }

      throw err;
    }
  }

  let discardClient = false;
  try {
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await handleDatabaseAuthFailure(err);
    if (isTransientConnectionError(err)) {
      discardClient = true;
    }
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      discardClient = true;
      logger.error('DB_ROLLBACK_ERROR', 'Failed to rollback PostgreSQL transaction', {
        meta: {
          error: sanitizeDbErrorMessage(
            rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr)
          ),
        },
      });
    }
    throw err;
  } finally {
    client.release(discardClient);
  }
}

export async function checkDbHealth(): Promise<{
  ok: boolean;
  latencyMs: number;
  error?: string;
}> {
  const startedAt = Date.now();
  try {
    if (!env.DATABASE_URL && !env.DATABASE_SECRET_ARN) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        error: 'DATABASE_URL is not configured',
      };
    }
    await query('SELECT 1 AS ok');
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    const message = sanitizeDbErrorMessage(
      err instanceof Error ? err.message : 'Database health check failed'
    );
    logger.warn('DB_HEALTH_CHECK_FAILED', message);
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      error: message,
    };
  }
}

export async function closePool(): Promise<void> {
  poolInitPromise = null;
  if (sharedPool) {
    const poolToClose = sharedPool;
    sharedPool = null;
    try {
      await poolToClose.end();
    } catch (err) {
      logger.warn('DB_POOL_CLOSE_WARN', 'Error closing PostgreSQL pool', {
        meta: {
          error: sanitizeDbErrorMessage(
            err instanceof Error ? err.message : String(err)
          ),
        },
      });
    }
  }
}
