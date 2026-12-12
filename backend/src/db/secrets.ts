import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';
import { env } from '../config/env';
import { ServiceUnavailableError } from '../utils/errors';
import { logger } from '../utils/logger';

export const DEFAULT_DATABASE_SECRET_TTL_MS = 5 * 60 * 1000;

interface CachedDatabaseSecret {
  connectionString: string;
  expiresAtMs: number;
}

const secretCache = new Map<string, CachedDatabaseSecret>();
const inFlightResolutions = new Map<string, Promise<string>>();

interface CachedGeminiSecret {
  apiKey: string;
  expiresAtMs: number;
}

const geminiSecretCache = new Map<string, CachedGeminiSecret>();
const geminiInFlightResolutions = new Map<string, Promise<string>>();

let defaultSecretsClient: SecretsManagerClient | null = null;
let injectedTestSecretsClient: SecretsManagerClient | null = null;

export function setSecretsManagerClientForTests(
  client: SecretsManagerClient | null
): void {
  injectedTestSecretsClient = client;
}

export function getSecretsManagerClient(): SecretsManagerClient {
  if (injectedTestSecretsClient) {
    return injectedTestSecretsClient;
  }
  if (!defaultSecretsClient) {
    defaultSecretsClient = new SecretsManagerClient({ region: env.AWS_REGION });
  }
  return defaultSecretsClient;
}

export function invalidateDatabaseSecretCache(secretArn?: string): void {
  if (secretArn) {
    secretCache.delete(secretArn);
  } else {
    secretCache.clear();
  }
}

export function invalidateGeminiSecretCache(secretArn?: string): void {
  if (secretArn) {
    geminiSecretCache.delete(secretArn);
  } else {
    geminiSecretCache.clear();
  }
}

function isPostgresUri(value: string): boolean {
  if (!/^postgres(ql)?:\/\//i.test(value)) {
    return false;
  }
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:') &&
      Boolean(parsed.hostname)
    );
  } catch {
    return false;
  }
}

function buildConnectionStringFromStructuredSecret(
  record: Record<string, unknown>
): string | null {
  const host =
    typeof record.host === 'string' && record.host.trim()
      ? record.host.trim()
      : null;
  const usernameRaw =
    typeof record.username === 'string'
      ? record.username
      : typeof record.user === 'string'
        ? record.user
        : null;
  const passwordRaw =
    typeof record.password === 'string' ? record.password : null;
  const databaseRaw =
    typeof record.database === 'string'
      ? record.database
      : typeof record.dbname === 'string'
        ? record.dbname
        : typeof record.db === 'string'
          ? record.db
          : null;

  if (!host || !usernameRaw || passwordRaw === null || !databaseRaw) {
    return null;
  }

  const rawPort = record.port;
  let portSegment = '';
  if (typeof rawPort === 'number' && Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535) {
    portSegment = `:${rawPort}`;
  } else if (typeof rawPort === 'string' && /^\d{1,5}$/.test(rawPort.trim())) {
    const portNum = Number.parseInt(rawPort.trim(), 10);
    if (portNum > 0 && portNum <= 65535) {
      portSegment = `:${portNum}`;
    }
  }

  const sslmode =
    typeof record.sslmode === 'string' && record.sslmode.trim()
      ? `?sslmode=${encodeURIComponent(record.sslmode.trim())}`
      : '';

  const user = encodeURIComponent(usernameRaw);
  const pass = encodeURIComponent(passwordRaw);
  const dbName = encodeURIComponent(databaseRaw.trim());

  return `postgresql://${user}:${pass}@${host}${portSegment}/${dbName}${sslmode}`;
}

/**
 * Parses a Secrets Manager payload containing either:
 * - a raw PostgreSQL connection string (`postgresql://...`)
 * - JSON `{ DATABASE_URL | databaseUrl | url | connectionString | database_url }`
 * - structured JSON `{ host, port, username, password, database }`
 */
export function parseDatabaseSecretPayload(rawSecret: string): string {
  const trimmed = rawSecret.trim();
  if (!trimmed) {
    throw new ServiceUnavailableError(
      'Database secret payload is empty.',
      'DATABASE_SECRET_INVALID'
    );
  }

  if (isPostgresUri(trimmed)) {
    return trimmed;
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(trimmed);
  } catch {
    throw new ServiceUnavailableError(
      'Database secret payload is neither a valid PostgreSQL URI nor valid JSON.',
      'DATABASE_SECRET_INVALID'
    );
  }

  if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
    throw new ServiceUnavailableError(
      'Database secret JSON payload must be an object.',
      'DATABASE_SECRET_INVALID'
    );
  }

  const record = parsedJson as Record<string, unknown>;
  const uriCandidates = [
    record.DATABASE_URL,
    record.databaseUrl,
    record.url,
    record.connectionString,
    record.database_url,
  ];

  for (const candidate of uriCandidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      const uri = candidate.trim();
      if (!isPostgresUri(uri)) {
        throw new ServiceUnavailableError(
          'Database secret URI field is not a valid PostgreSQL connection string.',
          'DATABASE_SECRET_INVALID'
        );
      }
      return uri;
    }
  }

  const structuredUri = buildConnectionStringFromStructuredSecret(record);
  if (structuredUri && isPostgresUri(structuredUri)) {
    return structuredUri;
  }

  throw new ServiceUnavailableError(
    'Database secret JSON does not contain a valid connection string or structured credentials.',
    'DATABASE_SECRET_INVALID'
  );
}

/**
 * Resolves and caches the PostgreSQL connection string from AWS Secrets Manager.
 * Never logs secret values or connection strings.
 */
export async function resolveDatabaseUrlFromSecretsManager(options?: {
  secretArn?: string;
  forceRefresh?: boolean;
  ttlMs?: number;
}): Promise<string> {
  const secretArn = (options?.secretArn ?? env.DATABASE_SECRET_ARN).trim();
  if (!secretArn) {
    throw new ServiceUnavailableError(
      'DATABASE_SECRET_ARN is not configured.',
      'DATABASE_NOT_CONFIGURED'
    );
  }

  const now = Date.now();
  if (!options?.forceRefresh) {
    const cached = secretCache.get(secretArn);
    if (cached && cached.expiresAtMs > now) {
      return cached.connectionString;
    }
  }

  const existingInFlight = inFlightResolutions.get(secretArn);
  if (existingInFlight && !options?.forceRefresh) {
    return existingInFlight;
  }

  const ttlMs = options?.ttlMs ?? DEFAULT_DATABASE_SECRET_TTL_MS;

  const fetchPromise = (async (): Promise<string> => {
    try {
      const client = getSecretsManagerClient();
      const response = await client.send(
        new GetSecretValueCommand({ SecretId: secretArn })
      );

      let rawPayload = '';
      if (typeof response.SecretString === 'string') {
        rawPayload = response.SecretString;
      } else if (response.SecretBinary) {
        rawPayload = Buffer.from(response.SecretBinary).toString('utf8');
      }

      const connectionString = parseDatabaseSecretPayload(rawPayload);
      secretCache.set(secretArn, {
        connectionString,
        expiresAtMs: Date.now() + ttlMs,
      });

      logger.info('DB_SECRET_RESOLVED', 'Resolved PostgreSQL credentials from Secrets Manager', {
        meta: {
          hasCachedValue: true,
          ttlMs,
        },
      });

      return connectionString;
    } catch (err) {
      if (err instanceof ServiceUnavailableError) {
        throw err;
      }
      const errName = err instanceof Error ? err.name : 'SecretsManagerError';
      logger.error('DB_SECRET_FETCH_FAILED', 'Failed to resolve PostgreSQL secret from Secrets Manager', {
        meta: {
          errorName: errName,
        },
      });
      throw new ServiceUnavailableError(
        'Failed to retrieve database credentials from AWS Secrets Manager.',
        'DATABASE_SECRET_UNAVAILABLE'
      );
    } finally {
      inFlightResolutions.delete(secretArn);
    }
  })();

  inFlightResolutions.set(secretArn, fetchPromise);
  return fetchPromise;
}

/**
 * Parses a Secrets Manager payload containing either:
 * - a raw Gemini API key string
 * - JSON `{ GEMINI_API_KEY | apiKey | secret }`
 */
export function parseGeminiSecretPayload(rawSecret: string): string {
  const trimmed = rawSecret.trim();
  if (!trimmed) {
    throw new ServiceUnavailableError(
      'Gemini secret payload is empty.',
      'GEMINI_SECRET_INVALID'
    );
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(trimmed);
    } catch {
      throw new ServiceUnavailableError(
        'Gemini secret payload is not valid JSON.',
        'GEMINI_SECRET_INVALID'
      );
    }

    if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
      throw new ServiceUnavailableError(
        'Gemini secret JSON payload must be an object.',
        'GEMINI_SECRET_INVALID'
      );
    }

    const record = parsedJson as Record<string, unknown>;
    const keyCandidates = [record.GEMINI_API_KEY, record.apiKey, record.secret];
    for (const candidate of keyCandidates) {
      if (typeof candidate === 'string' && candidate.trim()) {
        return candidate.trim();
      }
    }

    throw new ServiceUnavailableError(
      'Gemini secret JSON does not contain a valid API key.',
      'GEMINI_SECRET_INVALID'
    );
  }

  return trimmed;
}

/**
 * Resolves and caches the Gemini API key from AWS Secrets Manager.
 * Never logs secret values.
 */
export async function resolveGeminiApiKeyFromSecretsManager(options?: {
  secretArn?: string;
  forceRefresh?: boolean;
  ttlMs?: number;
}): Promise<string> {
  const secretArn = (options?.secretArn ?? env.GEMINI_SECRET_ARN).trim();
  if (!secretArn) {
    throw new ServiceUnavailableError(
      'GEMINI_SECRET_ARN is not configured.',
      'GEMINI_NOT_CONFIGURED'
    );
  }

  const now = Date.now();
  if (!options?.forceRefresh) {
    const cached = geminiSecretCache.get(secretArn);
    if (cached && cached.expiresAtMs > now) {
      return cached.apiKey;
    }
  }

  const existingInFlight = geminiInFlightResolutions.get(secretArn);
  if (existingInFlight && !options?.forceRefresh) {
    return existingInFlight;
  }

  const ttlMs = options?.ttlMs ?? DEFAULT_DATABASE_SECRET_TTL_MS;

  const fetchPromise = (async (): Promise<string> => {
    try {
      const client = getSecretsManagerClient();
      const response = await client.send(
        new GetSecretValueCommand({ SecretId: secretArn })
      );

      let rawPayload = '';
      if (typeof response.SecretString === 'string') {
        rawPayload = response.SecretString;
      } else if (response.SecretBinary) {
        rawPayload = Buffer.from(response.SecretBinary).toString('utf8');
      }

      const apiKey = parseGeminiSecretPayload(rawPayload);
      geminiSecretCache.set(secretArn, {
        apiKey,
        expiresAtMs: Date.now() + ttlMs,
      });

      logger.info('GEMINI_SECRET_RESOLVED', 'Resolved Gemini API key from Secrets Manager', {
        meta: {
          hasCachedValue: true,
          ttlMs,
        },
      });

      return apiKey;
    } catch (err) {
      if (err instanceof ServiceUnavailableError) {
        throw err;
      }
      const errName = err instanceof Error ? err.name : 'SecretsManagerError';
      logger.error('GEMINI_SECRET_FETCH_FAILED', 'Failed to resolve Gemini secret from Secrets Manager', {
        meta: {
          errorName: errName,
        },
      });
      throw new ServiceUnavailableError(
        'Failed to retrieve Gemini API key from AWS Secrets Manager.',
        'GEMINI_SECRET_UNAVAILABLE'
      );
    } finally {
      geminiInFlightResolutions.delete(secretArn);
    }
  })();

  geminiInFlightResolutions.set(secretArn, fetchPromise);
  return fetchPromise;
}
