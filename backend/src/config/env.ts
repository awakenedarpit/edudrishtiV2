import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4173',
];

export function resolveBackendRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

/**
 * Loads key=value pairs from `backend/.env` without overwriting existing
 * `process.env` variables so hosted environments (Render, Railway, ECS, etc.)
 * always take precedence.
 */
export function loadEnvFile(customEnvPath?: string): void {
  const envPath = customEnvPath || path.join(resolveBackendRoot(), '.env');
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    if (!key || process.env[key] !== undefined) continue;

    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadEnvFile();

const databaseSslSchema = z.enum(['verify-full', 'require', 'verify-ca', 'disable']);
export type DatabaseSslMode = z.infer<typeof databaseSslSchema>;

const databasePoolModeSchema = z.enum(['pooled', 'direct']);
export type DatabasePoolMode = z.infer<typeof databasePoolModeSchema>;

const notificationsEventModeSchema = z.enum(['local', 'eventbridge']);
export type NotificationsEventMode = z.infer<typeof notificationsEventModeSchema>;

const aiProviderSchema = z.enum(['gemini', 'openai', 'mock']);
export type AiProvider = z.infer<typeof aiProviderSchema>;

function isLocalDatabaseUrl(connectionString: string): boolean {
  if (!connectionString) return false;
  try {
    const parsed = new URL(connectionString);
    const hostname = parsed.hostname.toLowerCase();
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  } catch {
    return /(localhost|127\.0\.0\.1|::1)/i.test(connectionString);
  }
}

const isLambdaEnv = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
const rawDatabaseSslInput = process.env.DATABASE_SSL?.trim().toLowerCase() || undefined;

const rawEnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ENV: z.enum(['development', 'staging', 'production']).optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).optional(),
  DATABASE_URL: z.string().trim().default(''),
  DATABASE_URL_UNPOOLED: z.string().trim().default(''),
  DATABASE_SECRET_ARN: z.string().trim().default(''),
  DATABASE_SSL: databaseSslSchema.optional(),
  DATABASE_POOL_MODE: databasePoolModeSchema.default('pooled'),
  DATABASE_CONNECTION_TIMEOUT: z.coerce.number().int().min(1000).max(120000).default(20000),
  DATABASE_STATEMENT_TIMEOUT: z.coerce.number().int().min(1000).max(120000).default(15000),
  AWS_REGION: z.string().trim().min(1).default('us-east-1'),
  AWS_S3_BUCKET: z.string().trim().min(1).default('edudrishti-dev-documents'),
  COGNITO_REGION: z.string().trim().min(1).default('us-east-1'),
  COGNITO_USER_POOL_ID: z.string().trim().min(1).default('us-east-1_blt6qzv6M'),
  COGNITO_CLIENT_ID: z.string().trim().min(1).default('4cef2pvemeh3a2i8dfcibadum9'),
  COGNITO_PROVISIONING_ENABLED: z.string().trim().optional(),
  SES_SENDER_EMAIL: z.string().trim().default(''),
  SES_ENABLED: z.string().trim().default('false'),
  EVENTBRIDGE_BUS_NAME: z.string().trim().default(''),
  NOTIFICATION_QUEUE_URL: z.string().trim().default(''),
  NOTIFICATIONS_EVENT_MODE: notificationsEventModeSchema.default('local'),
  FRONTEND_ORIGIN: z.string().trim().default('http://localhost:5173'),
  ALLOWED_ORIGINS: z.string().trim().optional(),
  ALLOWED_ORIGIN: z.string().trim().optional(),
  LOCAL_JWT_SECRET: z.string().trim().default(''),
  AI_PROVIDER: aiProviderSchema.default('mock'),
  GEMINI_API_KEY: z.string().trim().default(''),
  GEMINI_SECRET_ARN: z.string().trim().default(''),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-3.5-flash-lite'),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(15000),
  OPENAI_API_KEY: z.string().trim().default(''),
  OPENAI_MODEL: z.string().trim().min(1).default('gpt-4o-mini'),
  TUTOR_PASSING_SCORE: z.coerce.number().min(1).max(100).default(80),
  TUTOR_REVIEW_SCORE: z.coerce.number().min(1).max(100).default(60),
  TUTOR_MAX_RETAKE_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(3),
  TUTOR_RETAKE_COOLDOWN_MINUTES: z.coerce.number().int().min(0).max(10080).default(30),
  CHAT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10000).default(30),
  CHAT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
});

const parsed = rawEnvSchema.safeParse({
  PORT: process.env.PORT ?? 4000,
  NODE_ENV: process.env.NODE_ENV || 'development',
  APP_ENV: process.env.APP_ENV?.trim() || undefined,
  DB_POOL_MAX: process.env.DB_POOL_MAX?.trim() || undefined,
  DATABASE_URL: process.env.DATABASE_URL ?? '',
  DATABASE_URL_UNPOOLED:
    process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '',
  DATABASE_SECRET_ARN: process.env.DATABASE_SECRET_ARN ?? '',
  DATABASE_SSL: rawDatabaseSslInput,
  DATABASE_POOL_MODE:
    process.env.DATABASE_POOL_MODE?.trim().toLowerCase() || undefined,
  DATABASE_CONNECTION_TIMEOUT:
    process.env.DATABASE_CONNECTION_TIMEOUT?.trim() || undefined,
  DATABASE_STATEMENT_TIMEOUT:
    process.env.DATABASE_STATEMENT_TIMEOUT?.trim() || undefined,
  AWS_REGION: process.env.AWS_REGION || 'us-east-1',
  AWS_S3_BUCKET:
    process.env.AWS_S3_BUCKET ||
    process.env.DOCUMENTS_BUCKET ||
    'edudrishti-dev-documents',
  COGNITO_REGION:
    process.env.COGNITO_REGION || process.env.AWS_REGION || 'us-east-1',
  COGNITO_USER_POOL_ID:
    process.env.COGNITO_USER_POOL_ID ||
    process.env.USER_POOL_ID ||
    'us-east-1_blt6qzv6M',
  COGNITO_CLIENT_ID:
    process.env.COGNITO_CLIENT_ID ||
    process.env.USER_POOL_CLIENT_ID ||
    '4cef2pvemeh3a2i8dfcibadum9',
  COGNITO_PROVISIONING_ENABLED: process.env.COGNITO_PROVISIONING_ENABLED,
  SES_SENDER_EMAIL: process.env.SES_SENDER_EMAIL ?? '',
  SES_ENABLED: process.env.SES_ENABLED?.trim().toLowerCase() || 'false',
  EVENTBRIDGE_BUS_NAME: process.env.EVENTBRIDGE_BUS_NAME ?? '',
  NOTIFICATION_QUEUE_URL: process.env.NOTIFICATION_QUEUE_URL ?? '',
  NOTIFICATIONS_EVENT_MODE:
    process.env.NOTIFICATIONS_EVENT_MODE?.trim().toLowerCase() || undefined,
  FRONTEND_ORIGIN: process.env.FRONTEND_ORIGIN || 'http://localhost:5173',
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  ALLOWED_ORIGIN: process.env.ALLOWED_ORIGIN,
  LOCAL_JWT_SECRET: process.env.LOCAL_JWT_SECRET ?? '',
  AI_PROVIDER:
    process.env.AI_PROVIDER?.trim().toLowerCase() ||
    (process.env.GEMINI_API_KEY?.trim() || process.env.GEMINI_SECRET_ARN?.trim()
      ? 'gemini'
      : process.env.OPENAI_API_KEY?.trim()
        ? 'openai'
        : undefined),
  GEMINI_API_KEY: process.env.GEMINI_API_KEY ?? '',
  GEMINI_SECRET_ARN: process.env.GEMINI_SECRET_ARN ?? '',
  GEMINI_MODEL: process.env.GEMINI_MODEL?.trim() || undefined,
  GEMINI_TIMEOUT_MS: process.env.GEMINI_TIMEOUT_MS?.trim() || undefined,
  OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? '',
  OPENAI_MODEL: process.env.OPENAI_MODEL?.trim() || undefined,
  TUTOR_PASSING_SCORE: process.env.TUTOR_PASSING_SCORE?.trim() || undefined,
  TUTOR_REVIEW_SCORE: process.env.TUTOR_REVIEW_SCORE?.trim() || undefined,
  TUTOR_MAX_RETAKE_ATTEMPTS: process.env.TUTOR_MAX_RETAKE_ATTEMPTS?.trim() || undefined,
  TUTOR_RETAKE_COOLDOWN_MINUTES:
    process.env.TUTOR_RETAKE_COOLDOWN_MINUTES?.trim() || undefined,
  CHAT_RATE_LIMIT_MAX: process.env.CHAT_RATE_LIMIT_MAX?.trim() || undefined,
  CHAT_RATE_LIMIT_WINDOW_MS: process.env.CHAT_RATE_LIMIT_WINDOW_MS?.trim() || undefined,
});

if (!parsed.success) {
  const issueSummary = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid backend environment configuration: ${issueSummary}`);
}

const raw = parsed.data;

if (raw.DATABASE_URL && !/^postgres(ql)?:\/\//i.test(raw.DATABASE_URL)) {
  throw new Error('DATABASE_URL must be a valid PostgreSQL connection URI.');
}

if (
  raw.DATABASE_URL_UNPOOLED &&
  !/^postgres(ql)?:\/\//i.test(raw.DATABASE_URL_UNPOOLED)
) {
  throw new Error(
    'DATABASE_URL_UNPOOLED must be a valid PostgreSQL connection URI.'
  );
}

const originValues = [
  raw.FRONTEND_ORIGIN,
  raw.ALLOWED_ORIGINS || '',
  raw.ALLOWED_ORIGIN || '',
]
  .join(',')
  .split(',')
  .map((item) => item.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const parsedAllowedOrigins = Array.from(
  new Set([...originValues, ...DEFAULT_ALLOWED_ORIGINS])
);

const resolvedLocalJwtSecret =
  raw.LOCAL_JWT_SECRET || randomBytes(32).toString('hex');

const resolvedAppEnv: 'development' | 'staging' | 'production' =
  raw.APP_ENV ?? (raw.NODE_ENV === 'production' ? 'production' : 'development');

const resolvedDatabaseSsl: DatabaseSslMode =
  raw.DATABASE_SSL ??
  (!isLambdaEnv && !raw.DATABASE_SECRET_ARN && isLocalDatabaseUrl(raw.DATABASE_URL)
    ? 'disable'
    : 'verify-full');

export interface EnvConfig {
  PORT: number;
  NODE_ENV: 'development' | 'test' | 'production';
  APP_ENV: 'development' | 'staging' | 'production';
  DB_POOL_MAX?: number;
  IS_LAMBDA: boolean;
  DATABASE_URL: string;
  DATABASE_URL_UNPOOLED: string;
  DATABASE_SECRET_ARN: string;
  DATABASE_SSL: DatabaseSslMode;
  DATABASE_SSL_EXPLICIT: boolean;
  DATABASE_POOL_MODE: DatabasePoolMode;
  DATABASE_CONNECTION_TIMEOUT: number;
  DATABASE_STATEMENT_TIMEOUT: number;
  AWS_REGION: string;
  AWS_S3_BUCKET: string;
  COGNITO_REGION: string;
  COGNITO_USER_POOL_ID: string;
  COGNITO_CLIENT_ID: string;
  COGNITO_PROVISIONING_ENABLED: boolean;
  SES_SENDER_EMAIL: string;
  SES_ENABLED: boolean;
  EVENTBRIDGE_BUS_NAME: string;
  NOTIFICATION_QUEUE_URL: string;
  NOTIFICATIONS_EVENT_MODE: NotificationsEventMode;
  FRONTEND_ORIGIN: string;
  ALLOWED_ORIGINS: string[];
  LOCAL_JWT_SECRET: string;
  AI_PROVIDER: AiProvider;
  GEMINI_API_KEY: string;
  GEMINI_SECRET_ARN: string;
  GEMINI_MODEL: string;
  GEMINI_TIMEOUT_MS: number;
  OPENAI_API_KEY: string;
  OPENAI_MODEL: string;
  TUTOR_PASSING_SCORE: number;
  TUTOR_REVIEW_SCORE: number;
  TUTOR_MAX_RETAKE_ATTEMPTS: number;
  TUTOR_RETAKE_COOLDOWN_MINUTES: number;
  CHAT_RATE_LIMIT_MAX: number;
  CHAT_RATE_LIMIT_WINDOW_MS: number;
  IS_PRODUCTION: boolean;
}

export const env: EnvConfig = {
  PORT: raw.PORT,
  NODE_ENV: raw.NODE_ENV,
  APP_ENV: resolvedAppEnv,
  DB_POOL_MAX: raw.DB_POOL_MAX,
  IS_LAMBDA: isLambdaEnv,
  DATABASE_URL: raw.DATABASE_URL,
  DATABASE_URL_UNPOOLED: raw.DATABASE_URL_UNPOOLED || raw.DATABASE_URL,
  DATABASE_SECRET_ARN: raw.DATABASE_SECRET_ARN,
  DATABASE_SSL: resolvedDatabaseSsl,
  DATABASE_SSL_EXPLICIT: Boolean(raw.DATABASE_SSL),
  DATABASE_POOL_MODE: raw.DATABASE_POOL_MODE,
  DATABASE_CONNECTION_TIMEOUT: raw.DATABASE_CONNECTION_TIMEOUT,
  DATABASE_STATEMENT_TIMEOUT: raw.DATABASE_STATEMENT_TIMEOUT,
  AWS_REGION: raw.AWS_REGION,
  AWS_S3_BUCKET: raw.AWS_S3_BUCKET,
  COGNITO_REGION: raw.COGNITO_REGION,
  COGNITO_USER_POOL_ID: raw.COGNITO_USER_POOL_ID,
  COGNITO_CLIENT_ID: raw.COGNITO_CLIENT_ID,
  COGNITO_PROVISIONING_ENABLED: raw.COGNITO_PROVISIONING_ENABLED === 'true',
  SES_SENDER_EMAIL: raw.SES_SENDER_EMAIL,
  SES_ENABLED: raw.SES_ENABLED === 'true',
  EVENTBRIDGE_BUS_NAME: raw.EVENTBRIDGE_BUS_NAME,
  NOTIFICATION_QUEUE_URL: raw.NOTIFICATION_QUEUE_URL,
  NOTIFICATIONS_EVENT_MODE: raw.NOTIFICATIONS_EVENT_MODE,
  FRONTEND_ORIGIN: raw.FRONTEND_ORIGIN,
  ALLOWED_ORIGINS: parsedAllowedOrigins,
  LOCAL_JWT_SECRET: resolvedLocalJwtSecret,
  AI_PROVIDER: raw.AI_PROVIDER,
  GEMINI_API_KEY: raw.GEMINI_API_KEY,
  GEMINI_SECRET_ARN: raw.GEMINI_SECRET_ARN,
  GEMINI_MODEL: raw.GEMINI_MODEL,
  GEMINI_TIMEOUT_MS: raw.GEMINI_TIMEOUT_MS,
  OPENAI_API_KEY: raw.OPENAI_API_KEY,
  OPENAI_MODEL: raw.OPENAI_MODEL,
  TUTOR_PASSING_SCORE: raw.TUTOR_PASSING_SCORE,
  TUTOR_REVIEW_SCORE: raw.TUTOR_REVIEW_SCORE,
  TUTOR_MAX_RETAKE_ATTEMPTS: raw.TUTOR_MAX_RETAKE_ATTEMPTS,
  TUTOR_RETAKE_COOLDOWN_MINUTES: raw.TUTOR_RETAKE_COOLDOWN_MINUTES,
  CHAT_RATE_LIMIT_MAX: raw.CHAT_RATE_LIMIT_MAX,
  CHAT_RATE_LIMIT_WINDOW_MS: raw.CHAT_RATE_LIMIT_WINDOW_MS,
  IS_PRODUCTION: raw.NODE_ENV === 'production',
};

export const {
  PORT,
  NODE_ENV,
  APP_ENV,
  DB_POOL_MAX,
  IS_LAMBDA,
  DATABASE_URL,
  DATABASE_URL_UNPOOLED,
  DATABASE_SECRET_ARN,
  DATABASE_SSL,
  DATABASE_SSL_EXPLICIT,
  DATABASE_POOL_MODE,
  DATABASE_CONNECTION_TIMEOUT,
  DATABASE_STATEMENT_TIMEOUT,
  AWS_REGION,
  AWS_S3_BUCKET,
  COGNITO_REGION,
  COGNITO_USER_POOL_ID,
  COGNITO_CLIENT_ID,
  COGNITO_PROVISIONING_ENABLED,
  SES_SENDER_EMAIL,
  SES_ENABLED,
  EVENTBRIDGE_BUS_NAME,
  NOTIFICATION_QUEUE_URL,
  NOTIFICATIONS_EVENT_MODE,
  FRONTEND_ORIGIN,
  ALLOWED_ORIGINS,
  LOCAL_JWT_SECRET,
  AI_PROVIDER,
  GEMINI_API_KEY,
  GEMINI_SECRET_ARN,
  GEMINI_MODEL,
  GEMINI_TIMEOUT_MS,
  OPENAI_API_KEY,
  OPENAI_MODEL,
  TUTOR_PASSING_SCORE,
  TUTOR_REVIEW_SCORE,
  TUTOR_MAX_RETAKE_ATTEMPTS,
  TUTOR_RETAKE_COOLDOWN_MINUTES,
  CHAT_RATE_LIMIT_MAX,
  CHAT_RATE_LIMIT_WINDOW_MS,
} = env;
