import {
  createHash,
  createHmac,
  createPublicKey,
  randomUUID,
  timingSafeEqual,
  verify as verifySignature,
  type JsonWebKey as NodeJsonWebKey,
  type KeyObject,
} from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { env } from '../config/env';
import { query } from '../db/pool';
import type { AccountStatus, AdminPermission, StudyMode, UserRole } from '../types';
import { getRequestIp, logger } from '../utils/logger';
import { sendError } from '../utils/response';

export interface CognitoJwk extends NodeJsonWebKey {
  kid: string;
  alg?: string;
  use?: string;
  kty: string;
}

export interface JwksResponse {
  keys: CognitoJwk[];
}

export interface JwtClaims {
  sub?: string;
  email?: string;
  memberId?: string;
  role?: string;
  token_use?: 'id' | 'access' | 'challenge' | string;
  purpose?: string;
  portal?: string;
  iss?: string;
  aud?: string;
  client_id?: string;
  jti?: string;
  iat?: number;
  nbf?: number;
  exp?: number;
  'cognito:username'?: string;
  'cognito:groups'?: string[];
  [key: string]: unknown;
}

export interface AuthenticatedUser {
  id: string;
  userId: string;
  cognitoSub?: string;
  email: string;
  memberId: string;
  name: string;
  avatarInitials: string;
  role: UserRole;
  status: AccountStatus;
  permissions: AdminPermission[];
  branch?: string;
  semester?: number;
  academicYear?: string;
  mustChangePassword: boolean;
  bio: string;
  studyMode?: StudyMode;
  subjects: string[];
  skills: string[];
  studyPreferences: string[];
  availabilitySlots: string[];
  isTutor: boolean;
  notificationsEnabled: boolean;
  emailDigestEnabled: boolean;
  createdBy?: string;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RequestAuthContext {
  user: AuthenticatedUser;
  claims: JwtClaims;
  tokenKey: string;
  expiresAtMs: number;
  provider: 'cognito' | 'local';
}

declare global {
  namespace Express {
    interface Request {
      auth?: RequestAuthContext;
    }
  }
}

export class JwtAuthError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(message: string, code = 'INVALID_TOKEN', statusCode = 401) {
    super(message);
    this.name = 'JwtAuthError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export const LOCAL_JWT_ISSUER = 'edudrishti-local';
const JWKS_CACHE_TTL_MS = 10 * 60 * 1000;
const JWKS_MIN_REFRESH_INTERVAL_MS = 30 * 1000;
const AUTH_CACHE_MAX_ENTRIES = 500;
const AUTH_USER_CACHE_TTL_MS = 20_000;
const REVOKED_TOKEN_CACHE_TTL_MS = 15_000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class BoundedTtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();

  constructor(private readonly maxEntries: number) {}

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh insertion order for LRU eviction
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  deleteWhere(predicate: (value: T, key: string) => boolean): void {
    for (const [key, entry] of this.store.entries()) {
      if (predicate(entry.value, key)) {
        this.store.delete(key);
      }
    }
  }

  clear(): void {
    this.store.clear();
  }
}

const authUserCache = new BoundedTtlCache<AuthenticatedUser>(AUTH_CACHE_MAX_ENTRIES);
const revokedTokenCache = new BoundedTtlCache<boolean>(AUTH_CACHE_MAX_ENTRIES);

export function invalidateAuthUserCache(userIdOrSub?: string): void {
  if (!userIdOrSub) {
    authUserCache.clear();
    return;
  }
  const target = userIdOrSub.trim();
  if (!target) {
    authUserCache.clear();
    return;
  }
  const targetLower = target.toLowerCase();
  authUserCache.deleteWhere(
    (user, key) =>
      key === `sub:${target}` ||
      key === `email:${targetLower}` ||
      user.id === target ||
      user.userId === target ||
      user.cognitoSub === target ||
      user.email.toLowerCase() === targetLower
  );
}

export function markTokenRevokedInCache(tokenKey: string): void {
  if (!tokenKey) return;
  revokedTokenCache.set(tokenKey, true, REVOKED_TOKEN_CACHE_TTL_MS);
}

interface JwksCacheState {
  keys: Map<string, KeyObject>;
  expiresAt: number;
  fetchedAt: number;
}

const jwksCache: JwksCacheState = {
  keys: new Map<string, KeyObject>(),
  expiresAt: 0,
  fetchedAt: 0,
};

let customJwksFetcher: ((url: string) => Promise<JwksResponse>) | null = null;

export function setJwksFetcherForTests(
  fetcher: ((url: string) => Promise<JwksResponse>) | null
): void {
  customJwksFetcher = fetcher;
  jwksCache.keys.clear();
  jwksCache.expiresAt = 0;
  jwksCache.fetchedAt = 0;
}

function getCognitoIssuer(): string {
  return `https://cognito-idp.${env.COGNITO_REGION}.amazonaws.com/${env.COGNITO_USER_POOL_ID}`;
}

function getCognitoJwksUrl(): string {
  return `${getCognitoIssuer()}/.well-known/jwks.json`;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64url');
}

function base64UrlDecodeToBuffer(input: string): Buffer {
  return Buffer.from(input, 'base64url');
}

function computeTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function getTokenKey(token: string, claims?: JwtClaims): string {
  if (claims && typeof claims.jti === 'string' && claims.jti.length > 0) {
    return `jti:${claims.jti}`;
  }
  return `sha256:${computeTokenHash(token)}`;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function signLocalToken(
  user: Pick<AuthenticatedUser, 'id' | 'email' | 'memberId' | 'role'>,
  ttlSeconds = 8 * 60 * 60
): { token: string; jti: string; expiresAtMs: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + ttlSeconds;
  const jti = randomUUID();
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload: JwtClaims = {
    sub: user.id,
    email: user.email,
    memberId: user.memberId,
    role: user.role,
    token_use: 'id',
    iss: LOCAL_JWT_ISSUER,
    aud: env.COGNITO_CLIENT_ID,
    jti,
    iat: nowSec,
    exp,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(
    JSON.stringify(payload)
  )}`;
  const sig = createHmac('sha256', env.LOCAL_JWT_SECRET)
    .update(signingInput)
    .digest();

  return {
    token: `${signingInput}.${base64UrlEncode(sig)}`,
    jti,
    expiresAtMs: exp * 1000,
  };
}

export function signChallengeToken(
  user: Pick<AuthenticatedUser, 'id' | 'email'>,
  portal?: string,
  ttlSeconds = 10 * 60
): { token: string; jti: string; expiresAtMs: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + ttlSeconds;
  const jti = randomUUID();
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload: JwtClaims = {
    sub: user.id,
    email: user.email,
    purpose: 'NEW_PASSWORD_REQUIRED',
    token_use: 'challenge',
    ...(portal ? { portal } : {}),
    iss: LOCAL_JWT_ISSUER,
    aud: env.COGNITO_CLIENT_ID,
    jti,
    iat: nowSec,
    exp,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(
    JSON.stringify(payload)
  )}`;
  const sig = createHmac('sha256', env.LOCAL_JWT_SECRET)
    .update(signingInput)
    .digest();

  return {
    token: `${signingInput}.${base64UrlEncode(sig)}`,
    jti,
    expiresAtMs: exp * 1000,
  };
}

function parseJwt(token: string): {
  header: { alg?: string; kid?: string; typ?: string };
  claims: JwtClaims;
  signingInput: string;
  signatureBuf: Buffer;
} {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new JwtAuthError('Malformed JWT format.', 'INVALID_TOKEN', 401);
  }

  try {
    const header = JSON.parse(
      base64UrlDecodeToBuffer(parts[0]).toString('utf8')
    ) as { alg?: string; kid?: string; typ?: string };
    const claims = JSON.parse(
      base64UrlDecodeToBuffer(parts[1]).toString('utf8')
    ) as JwtClaims;
    const signatureBuf = base64UrlDecodeToBuffer(parts[2]);

    if (
      !header ||
      typeof header !== 'object' ||
      Array.isArray(header) ||
      !claims ||
      typeof claims !== 'object' ||
      Array.isArray(claims)
    ) {
      throw new JwtAuthError('Unable to decode JWT segments.', 'INVALID_TOKEN', 401);
    }

    return {
      header,
      claims,
      signingInput: `${parts[0]}.${parts[1]}`,
      signatureBuf,
    };
  } catch {
    throw new JwtAuthError('Unable to decode JWT segments.', 'INVALID_TOKEN', 401);
  }
}

async function fetchJwks(url: string): Promise<JwksResponse> {
  if (customJwksFetcher) {
    return customJwksFetcher(url);
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new JwtAuthError(
      `Unable to fetch Cognito JWKS (${response.status}).`,
      'JWKS_FETCH_FAILED',
      401
    );
  }
  return (await response.json()) as JwksResponse;
}

async function getCognitoPublicKey(kid: string): Promise<KeyObject> {
  const now = Date.now();
  if (now < jwksCache.expiresAt && jwksCache.keys.has(kid)) {
    return jwksCache.keys.get(kid)!;
  }

  const canRefresh =
    jwksCache.keys.size === 0 ||
    now >= jwksCache.expiresAt ||
    now - jwksCache.fetchedAt >= JWKS_MIN_REFRESH_INTERVAL_MS;

  if (canRefresh) {
    const jwks = await fetchJwks(getCognitoJwksUrl());
    if (!jwks || !Array.isArray(jwks.keys)) {
      throw new JwtAuthError('Invalid Cognito JWKS payload.', 'JWKS_INVALID', 401);
    }

    const nextKeys = new Map<string, KeyObject>();
    for (const jwk of jwks.keys) {
      if (!jwk.kid) continue;
      try {
        nextKeys.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
      } catch {
        // Ignore malformed JWK entry
      }
    }

    jwksCache.keys = nextKeys;
    jwksCache.fetchedAt = now;
    jwksCache.expiresAt = now + JWKS_CACHE_TTL_MS;
  }

  const keyObj = jwksCache.keys.get(kid);
  if (!keyObj) {
    throw new JwtAuthError('Unknown Cognito signing key (kid).', 'UNKNOWN_KID', 401);
  }
  return keyObj;
}

function assertTimeClaims(claims: JwtClaims): number {
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp)) {
    throw new JwtAuthError('JWT missing exp claim.', 'TOKEN_EXPIRED', 401);
  }
  if (nowSec >= claims.exp) {
    throw new JwtAuthError('JWT has expired.', 'TOKEN_EXPIRED', 401);
  }
  if (typeof claims.nbf === 'number' && nowSec < claims.nbf) {
    throw new JwtAuthError('JWT is not yet valid.', 'TOKEN_NOT_ACTIVE', 401);
  }
  return claims.exp * 1000;
}

function verifyHs256Signature(signingInput: string, signatureBuf: Buffer): void {
  const expectedSig = createHmac('sha256', env.LOCAL_JWT_SECRET)
    .update(signingInput)
    .digest();
  if (
    signatureBuf.length !== expectedSig.length ||
    !timingSafeEqual(signatureBuf, expectedSig)
  ) {
    throw new JwtAuthError('Invalid JWT signature.', 'INVALID_SIGNATURE', 401);
  }
}

async function isTokenRevoked(tokenKey: string): Promise<boolean> {
  const cached = revokedTokenCache.get(tokenKey);
  if (cached !== undefined) {
    return cached;
  }
  const nowMs = Date.now();
  const result = await query<{ token_key: string }>(
    'SELECT token_key FROM revoked_tokens WHERE token_key = $1 AND expires_at_ms > $2 LIMIT 1',
    [tokenKey, nowMs]
  );
  const revoked = (result.rowCount ?? 0) > 0;
  revokedTokenCache.set(tokenKey, revoked, REVOKED_TOKEN_CACHE_TTL_MS);
  return revoked;
}

export async function revokeToken(
  tokenKey: string,
  expiresAtMs: number,
  userId?: string
): Promise<void> {
  await query(
    `INSERT INTO revoked_tokens (token_key, user_id, expires_at_ms)
     VALUES ($1, $2, $3)
     ON CONFLICT (token_key) DO UPDATE
       SET user_id = COALESCE(EXCLUDED.user_id, revoked_tokens.user_id),
           expires_at_ms = GREATEST(revoked_tokens.expires_at_ms, EXCLUDED.expires_at_ms)`,
    [tokenKey, userId ?? null, expiresAtMs]
  );
  markTokenRevokedInCache(tokenKey);
}

export function tryExtractRevocationInfo(token: string): {
  tokenKey: string;
  expiresAtMs: number;
  sub?: string;
} | null {
  try {
    const { claims } = parseJwt(token);
    const expiresAtMs =
      typeof claims.exp === 'number' && Number.isFinite(claims.exp)
        ? claims.exp * 1000
        : Date.now() + 8 * 60 * 60 * 1000;
    return {
      tokenKey: getTokenKey(token, claims),
      expiresAtMs,
      sub: typeof claims.sub === 'string' ? claims.sub : undefined,
    };
  } catch {
    return null;
  }
}

export async function verifyChallengeToken(token: string): Promise<{
  claims: JwtClaims;
  tokenKey: string;
  expiresAtMs: number;
}> {
  const { header, claims, signingInput, signatureBuf } = parseJwt(token);
  if (header.alg !== 'HS256') {
    throw new JwtAuthError(
      'Invalid challenge token algorithm.',
      'INVALID_CHALLENGE',
      401
    );
  }

  verifyHs256Signature(signingInput, signatureBuf);

  if (
    claims.iss !== LOCAL_JWT_ISSUER ||
    claims.aud !== env.COGNITO_CLIENT_ID ||
    claims.token_use !== 'challenge' ||
    claims.purpose !== 'NEW_PASSWORD_REQUIRED'
  ) {
    throw new JwtAuthError(
      'Invalid password challenge token.',
      'INVALID_CHALLENGE',
      401
    );
  }

  const expiresAtMs = assertTimeClaims(claims);
  const tokenKey = getTokenKey(token, claims);
  if (await isTokenRevoked(tokenKey)) {
    throw new JwtAuthError(
      'Password challenge token has already been used or revoked.',
      'CHALLENGE_REVOKED',
      401
    );
  }

  return { claims, tokenKey, expiresAtMs };
}

async function verifyJwtSignatureAndClaims(token: string): Promise<{
  claims: JwtClaims;
  provider: 'cognito' | 'local';
  tokenKey: string;
  expiresAtMs: number;
}> {
  const { header, claims, signingInput, signatureBuf } = parseJwt(token);

  if (header.alg === 'HS256') {
    verifyHs256Signature(signingInput, signatureBuf);

    if (claims.iss !== LOCAL_JWT_ISSUER) {
      throw new JwtAuthError('Invalid local token issuer.', 'INVALID_ISSUER', 401);
    }
    if (claims.aud !== env.COGNITO_CLIENT_ID) {
      throw new JwtAuthError('Invalid token audience.', 'INVALID_AUDIENCE', 401);
    }
    if (claims.token_use === 'challenge') {
      throw new JwtAuthError(
        'Challenge token cannot be used as an API access token.',
        'INVALID_TOKEN_USE',
        401
      );
    }

    const expiresAtMs = assertTimeClaims(claims);
    const tokenKey = getTokenKey(token, claims);

    return { claims, provider: 'local', tokenKey, expiresAtMs };
  }

  if (header.alg === 'RS256') {
    if (!header.kid) {
      throw new JwtAuthError('Cognito JWT missing key id (kid).', 'MISSING_KID', 401);
    }

    const publicKey = await getCognitoPublicKey(header.kid);
    const validSig = verifySignature(
      'RSA-SHA256',
      Buffer.from(signingInput, 'utf8'),
      publicKey,
      signatureBuf
    );
    if (!validSig) {
      throw new JwtAuthError(
        'Invalid Cognito JWT signature.',
        'INVALID_SIGNATURE',
        401
      );
    }

    if (claims.iss !== getCognitoIssuer()) {
      throw new JwtAuthError(
        'Invalid Cognito token issuer.',
        'INVALID_ISSUER',
        401
      );
    }

    if (claims.token_use === 'id') {
      if (claims.aud !== env.COGNITO_CLIENT_ID) {
        throw new JwtAuthError(
          'Invalid Cognito ID token audience.',
          'INVALID_AUDIENCE',
          401
        );
      }
    } else if (claims.token_use === 'access') {
      if (claims.client_id !== env.COGNITO_CLIENT_ID) {
        throw new JwtAuthError(
          'Invalid Cognito access token client_id.',
          'INVALID_CLIENT_ID',
          401
        );
      }
    } else {
      throw new JwtAuthError(
        'Unsupported Cognito token_use claim.',
        'INVALID_TOKEN_USE',
        401
      );
    }

    const expiresAtMs = assertTimeClaims(claims);
    const tokenKey = getTokenKey(token, claims);

    return { claims, provider: 'cognito', tokenKey, expiresAtMs };
  }

  throw new JwtAuthError('Unsupported JWT algorithm.', 'UNSUPPORTED_ALG', 401);
}

export async function verifyJwtToken(token: string): Promise<{
  claims: JwtClaims;
  provider: 'cognito' | 'local';
  tokenKey: string;
  expiresAtMs: number;
}> {
  const verified = await verifyJwtSignatureAndClaims(token);
  if (await isTokenRevoked(verified.tokenKey)) {
    throw new JwtAuthError('Token has been revoked.', 'TOKEN_REVOKED', 401);
  }
  return verified;
}

interface DbUserRow {
  id: string;
  cognito_sub: string | null;
  email: string;
  member_id: string;
  name: string;
  avatar_initials: string;
  role: UserRole;
  status: AccountStatus;
  permissions: string[] | null;
  branch: string | null;
  semester: number | null;
  academic_year: string | null;
  must_change_password: boolean;
  bio: string | null;
  study_mode: StudyMode | null;
  subjects: string[] | null;
  skills: string[] | null;
  study_preferences: string[] | null;
  availability_slots: string[] | null;
  is_tutor: boolean;
  notifications_enabled: boolean;
  email_digest_enabled: boolean;
  created_by: string | null;
  last_login_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIsoString(val: Date | string | null | undefined): string | undefined {
  if (!val) return undefined;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function mapUserRow(row: DbUserRow): AuthenticatedUser {
  return {
    id: row.id,
    userId: row.id,
    cognitoSub: row.cognito_sub ?? undefined,
    email: row.email,
    memberId: row.member_id,
    name: row.name,
    avatarInitials: row.avatar_initials,
    role: row.role,
    status: row.status,
    permissions: (row.permissions ?? []) as AdminPermission[],
    branch: row.branch ?? undefined,
    semester: row.semester ?? undefined,
    academicYear: row.academic_year ?? undefined,
    mustChangePassword: Boolean(row.must_change_password),
    bio: row.bio ?? '',
    studyMode: row.study_mode ?? undefined,
    subjects: row.subjects ?? [],
    skills: row.skills ?? [],
    studyPreferences: row.study_preferences ?? [],
    availabilitySlots: row.availability_slots ?? [],
    isTutor: Boolean(row.is_tutor),
    notificationsEnabled: Boolean(row.notifications_enabled),
    emailDigestEnabled: Boolean(row.email_digest_enabled),
    createdBy: row.created_by ?? undefined,
    lastLoginAt: toIsoString(row.last_login_at),
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

const USER_SELECT_COLUMNS = `
  id, cognito_sub, email, member_id, name, avatar_initials, role, status,
  permissions, branch, semester, academic_year, must_change_password, bio,
  study_mode, subjects, skills, study_preferences, availability_slots,
  is_tutor, notifications_enabled, email_digest_enabled, created_by,
  last_login_at, created_at, updated_at
`;

async function findAuthoritativeUser(
  claims: JwtClaims,
  provider: 'cognito' | 'local' = 'local'
): Promise<AuthenticatedUser | null> {
  const sub = typeof claims.sub === 'string' ? claims.sub.trim() : '';
  const email =
    typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';

  if (!sub && !email) {
    return null;
  }

  const cacheKey = sub ? `sub:${sub}` : `email:${email}`;
  const cached = authUserCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  if (sub) {
    const bySub = await query<DbUserRow>(
      `SELECT ${USER_SELECT_COLUMNS}
       FROM users
       WHERE cognito_sub = $1 OR id = $1
       LIMIT 1`,
      [sub]
    );
    if (bySub.rows[0]) {
      const user = mapUserRow(bySub.rows[0]);
      authUserCache.set(cacheKey, user, AUTH_USER_CACHE_TTL_MS);
      return user;
    }
  }

  if (email) {
    const byEmail = await query<DbUserRow>(
      `SELECT ${USER_SELECT_COLUMNS}
       FROM users
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [email]
    );
    const matchedRow = byEmail.rows[0];
    if (matchedRow) {
      if (provider === 'cognito' && sub && matchedRow.cognito_sub === null) {
        try {
          const updated = await query<{ cognito_sub: string | null }>(
            'UPDATE users SET cognito_sub = $1 WHERE id = $2 AND cognito_sub IS NULL RETURNING cognito_sub',
            [sub, matchedRow.id]
          );
          if (updated.rows[0]?.cognito_sub) {
            matchedRow.cognito_sub = updated.rows[0].cognito_sub;
          }
        } catch (err) {
          logger.warn(
            'COGNITO_SUB_BACKFILL_FAILED',
            'Unable to backfill cognito_sub for user matched by email',
            {
              actorId: matchedRow.id,
              meta: { error: err instanceof Error ? err.message : String(err) },
            }
          );
        }
      }
      const user = mapUserRow(matchedRow);
      authUserCache.set(cacheKey, user, AUTH_USER_CACHE_TTL_MS);
      return user;
    }
  }

  return null;
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const cleanPath = req.originalUrl ? req.originalUrl.split('?')[0] : req.path;
  const ip = getRequestIp(req);
  const token = extractBearerToken(req);

  if (!token) {
    sendError(res, 401, 'UNAUTHORIZED', 'Missing Bearer authorization token.');
    return;
  }

  let verified;
  try {
    verified = await verifyJwtSignatureAndClaims(token);
  } catch (err) {
    if (err instanceof JwtAuthError) {
      logger.security('AUTH_TOKEN_REJECTED', err.message, {
        method: req.method,
        path: cleanPath,
        statusCode: err.statusCode,
        ip,
        meta: { code: err.code },
      });
      sendError(res, err.statusCode, err.code, err.message);
      return;
    }

    next(err);
    return;
  }

  try {
    const [revoked, user] = await Promise.all([
      isTokenRevoked(verified.tokenKey),
      findAuthoritativeUser(verified.claims, verified.provider),
    ]);

    if (revoked) {
      const revokedErr = new JwtAuthError('Token has been revoked.', 'TOKEN_REVOKED', 401);
      logger.security('AUTH_TOKEN_REJECTED', revokedErr.message, {
        method: req.method,
        path: cleanPath,
        statusCode: revokedErr.statusCode,
        ip,
        meta: { code: revokedErr.code },
      });
      sendError(res, revokedErr.statusCode, revokedErr.code, revokedErr.message);
      return;
    }
    if (!user) {
      logger.security(
        'AUTH_USER_NOT_PROVISIONED',
        'Authenticated JWT user not found in directory.',
        {
          method: req.method,
          path: cleanPath,
          statusCode: 403,
          ip,
        }
      );
      sendError(
        res,
        403,
        'USER_NOT_PROVISIONED',
        'User account is not provisioned in EduDrishti directory.'
      );
      return;
    }

    if (user.status !== 'ACTIVE') {
      logger.security(
        'AUTH_DEACTIVATED_ACCESS_BLOCKED',
        'Deactivated user attempted API access.',
        {
          actorId: user.id,
          actorRole: user.role,
          method: req.method,
          path: cleanPath,
          statusCode: 403,
          ip,
        }
      );
      sendError(
        res,
        403,
        'ACCOUNT_DEACTIVATED',
        'Your account has been deactivated by an administrator.'
      );
      return;
    }

    req.auth = {
      user,
      claims: verified.claims,
      tokenKey: verified.tokenKey,
      expiresAtMs: verified.expiresAtMs,
      provider: verified.provider,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(
  ...roles: Array<UserRole | UserRole[]>
): RequestHandler {
  const allowedRoles = roles.flat();
  return (req: Request, res: Response, next: NextFunction): void => {
    const auth = req.auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }

    if (!allowedRoles.includes(auth.user.role)) {
      const cleanPath = req.originalUrl ? req.originalUrl.split('?')[0] : req.path;
      logger.security(
        'RBAC_ROLE_DENIED',
        `Role ${auth.user.role} denied on ${req.method} ${cleanPath}`,
        {
          actorId: auth.user.id,
          actorRole: auth.user.role,
          method: req.method,
          path: cleanPath,
          statusCode: 403,
          ip: getRequestIp(req),
          meta: { requiredRoles: allowedRoles },
        }
      );
      sendError(
        res,
        403,
        'FORBIDDEN_ROLE',
        `Role '${auth.user.role}' is not authorized for this action. Required: ${allowedRoles.join(' or ')}.`
      );
      return;
    }

    next();
  };
}

export function requirePermission(
  ...permissions: Array<AdminPermission | AdminPermission[]>
): RequestHandler {
  const requiredPermissions = permissions.flat();
  return (req: Request, res: Response, next: NextFunction): void => {
    const auth = req.auth;
    if (!auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }

    if (auth.user.role === 'SUPER_ADMIN') {
      next();
      return;
    }

    const cleanPath = req.originalUrl ? req.originalUrl.split('?')[0] : req.path;
    const ip = getRequestIp(req);

    if (auth.user.role !== 'ADMIN') {
      logger.security(
        'RBAC_ADMIN_REQUIRED',
        `Non-admin ${auth.user.role} blocked from ${cleanPath}`,
        {
          actorId: auth.user.id,
          actorRole: auth.user.role,
          method: req.method,
          path: cleanPath,
          statusCode: 403,
          ip,
        }
      );
      sendError(res, 403, 'FORBIDDEN', 'Administrator privileges required.');
      return;
    }

    const userPermissions = auth.user.permissions || [];
    const missing = requiredPermissions.filter(
      (perm) => !userPermissions.includes(perm)
    );

    if (missing.length > 0) {
      logger.security(
        'RBAC_PERMISSION_DENIED',
        `Admin missing permission '${missing.join(', ')}'`,
        {
          actorId: auth.user.id,
          actorRole: auth.user.role,
          method: req.method,
          path: cleanPath,
          statusCode: 403,
          ip,
          meta: { missingPermissions: missing },
        }
      );
      sendError(
        res,
        403,
        'FORBIDDEN_PERMISSION',
        `Missing required administrator permission: '${missing[0]}'.`
      );
      return;
    }

    next();
  };
}

export function blockPublicRegistration(req: Request, res: Response): void {
  const cleanPath = req.originalUrl ? req.originalUrl.split('?')[0] : req.path;
  logger.security(
    'PUBLIC_REGISTRATION_BLOCKED',
    'Blocked attempt to access public registration endpoint.',
    {
      method: req.method,
      path: cleanPath,
      statusCode: 403,
      ip: getRequestIp(req),
    }
  );
  sendError(
    res,
    403,
    'PUBLIC_REGISTRATION_DISABLED',
    'Public registration is disabled. Accounts must be created by an authorized administrator.'
  );
}
