import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { env } from '../config/env';
import { ServiceUnavailableError } from '../utils/errors';
import { logger } from '../utils/logger';

let sharedPool: Pool | null = null;

export function resolveSslOption(connectionString: string): { rejectUnauthorized: boolean } | undefined {
  try {
    const parsed = new URL(connectionString);
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (sslMode === 'disable') {
      return undefined;
    }
    const hostname = parsed.hostname.toLowerCase();
    const isLocalHost =
      hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

    if (sslMode === 'require' || sslMode === 'verify-ca' || sslMode === 'verify-full' || sslMode === 'prefer' || !isLocalHost) {
      return { rejectUnauthorized: false };
    }
    return undefined;
  } catch {
    const requiresSsl = /sslmode=require/i.test(connectionString);
    const isLocalHost = /(localhost|127\.0\.0\.1)/i.test(connectionString);
    if (requiresSsl || !isLocalHost) {
      return { rejectUnauthorized: false };
    }
    return undefined;
  }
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
    connectionTimeoutMillis: 20000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  });

  // Prevent unhandled error events from Neon idle disconnects from crashing Node.
  pool.on('error', (err: Error) => {
    logger.warn('DB_POOL_IDLE_ERROR', 'Unexpected PostgreSQL pool client error', {
      meta: { error: err.message },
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
          meta: { error: err.message },
        });
      });
    }
  });

  return pool;
}

function isTransientConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message || '') : '';
  return (
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ETIMEDOUT' ||
    code === '57P01' ||
    /ECONNRESET|Connection terminated unexpectedly|Client has encountered a connection error/i.test(
      msg
    )
  );
}

export function getPool(): Pool {
  if (!sharedPool) {
    const maxConnections = env.DB_POOL_MAX ?? (env.IS_LAMBDA ? 2 : 10);
    sharedPool = createPool(env.DATABASE_URL, maxConnections);
  }
  return sharedPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  const pool = getPool();
  try {
    return await pool.query<T>(text, params);
  } catch (err) {
    if (isTransientConnectionError(err)) {
      logger.warn('DB_QUERY_RETRY', 'Retrying PostgreSQL query after transient connection reset', {
        meta: { error: err instanceof Error ? err.message : String(err) },
      });
      return pool.query<T>(text, params);
    }
    throw err;
  }
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const pool = getPool();
  const client = await pool.connect();
  let discardClient = false;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    if (isTransientConnectionError(err)) {
      discardClient = true;
    }
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      discardClient = true;
      logger.error('DB_ROLLBACK_ERROR', 'Failed to rollback PostgreSQL transaction', {
        meta: {
          error: rollbackErr instanceof Error ? rollbackErr.message : String(rollbackErr),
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
    if (!env.DATABASE_URL) {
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
    const message = err instanceof Error ? err.message : 'Database health check failed';
    logger.warn('DB_HEALTH_CHECK_FAILED', message);
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      error: message,
    };
  }
}

export async function closePool(): Promise<void> {
  if (sharedPool) {
    const poolToClose = sharedPool;
    sharedPool = null;
    try {
      await poolToClose.end();
    } catch (err) {
      logger.warn('DB_POOL_CLOSE_WARN', 'Error closing PostgreSQL pool', {
        meta: { error: err instanceof Error ? err.message : String(err) },
      });
    }
  }
}
