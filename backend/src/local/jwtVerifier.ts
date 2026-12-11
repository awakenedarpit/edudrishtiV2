import {
  createHash,
  createHmac,
  createPublicKey,
  randomBytes,
  randomUUID,
  timingSafeEqual,
  verify as verifySignature,
  type JsonWebKey as NodeJsonWebKey,
  type KeyObject,
} from 'node:crypto';
import type { LocalDb, LocalUserRecord } from './localDb';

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

export interface VerifiedJwtResult {
  claims: JwtClaims;
  provider: 'cognito' | 'local';
  revocationKey: string;
  expiresAtMs: number;
}

export interface JwtVerifierOptions {
  region?: string;
  userPoolId?: string;
  clientId?: string;
  localJwtSecret?: string;
  jwksFetcher?: (jwksUrl: string) => Promise<JwksResponse>;
  jwksCacheTtlMs?: number;
}

export class JwtVerificationError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(message: string, code = 'INVALID_TOKEN', statusCode = 401) {
    super(message);
    this.name = 'JwtVerificationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64url');
}

export function base64UrlDecodeToBuffer(input: string): Buffer {
  return Buffer.from(input, 'base64url');
}

export function computeTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export class JwtVerifier {
  public readonly region: string;
  public readonly userPoolId: string;
  public readonly clientId: string;
  public readonly jwksUrl: string;
  public readonly expectedCognitoIssuer: string;
  public readonly localIssuer = 'edudrishti-local';

  private readonly localSecret: string;
  private readonly jwksFetcher: (jwksUrl: string) => Promise<JwksResponse>;
  private readonly jwksCacheTtlMs: number;
  private cachedKeys = new Map<string, KeyObject>();
  private cacheExpiresAt = 0;

  constructor(
    private readonly db: LocalDb,
    options: JwtVerifierOptions = {}
  ) {
    this.region =
      options.region ||
      process.env.COGNITO_REGION ||
      process.env.AWS_REGION ||
      'us-east-1';
    this.userPoolId =
      options.userPoolId ||
      process.env.COGNITO_USER_POOL_ID ||
      process.env.USER_POOL_ID ||
      'us-east-1_blt6qzv6M';
    this.clientId =
      options.clientId ||
      process.env.COGNITO_CLIENT_ID ||
      process.env.USER_POOL_CLIENT_ID ||
      '4cef2pvemeh3a2i8dfcibadum9';
    this.expectedCognitoIssuer = `https://cognito-idp.${this.region}.amazonaws.com/${this.userPoolId}`;
    this.jwksUrl = `${this.expectedCognitoIssuer}/.well-known/jwks.json`;

    const configuredSecret = (options.localJwtSecret ?? process.env.LOCAL_JWT_SECRET ?? '').trim();
    this.localSecret = configuredSecret || randomBytes(32).toString('hex');
    this.jwksCacheTtlMs = options.jwksCacheTtlMs ?? 10 * 60 * 1000;
    this.jwksFetcher =
      options.jwksFetcher ||
      (async (url: string): Promise<JwksResponse> => {
        const res = await fetch(url);
        if (!res.ok) {
          throw new JwtVerificationError(
            `Unable to fetch Cognito JWKS (${res.status}).`,
            'JWKS_FETCH_FAILED',
            401
          );
        }
        return (await res.json()) as JwksResponse;
      });
  }

  public signLocalToken(
    user: Pick<LocalUserRecord, 'userId' | 'email' | 'memberId' | 'role'>,
    ttlSeconds = 8 * 60 * 60
  ): { token: string; jti: string; expiresAt: number } {
    const nowSec = Math.floor(Date.now() / 1000);
    const exp = nowSec + ttlSeconds;
    const jti = randomUUID();
    const header = { alg: 'HS256', typ: 'JWT' };
    const payload: JwtClaims = {
      sub: user.userId,
      email: user.email,
      memberId: user.memberId,
      role: user.role,
      token_use: 'id',
      iss: this.localIssuer,
      aud: this.clientId,
      jti,
      iat: nowSec,
      exp,
    };

    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const sig = createHmac('sha256', this.localSecret).update(signingInput).digest();
    return {
      token: `${signingInput}.${base64UrlEncode(sig)}`,
      jti,
      expiresAt: exp * 1000,
    };
  }

  public signChallengeToken(
    user: Pick<LocalUserRecord, 'userId' | 'email'>,
    portal?: string,
    ttlSeconds = 10 * 60
  ): { token: string; jti: string; expiresAt: number } {
    const nowSec = Math.floor(Date.now() / 1000);
    const exp = nowSec + ttlSeconds;
    const jti = randomUUID();
    const header = { alg: 'HS256', typ: 'JWT' };
    const payload: JwtClaims = {
      sub: user.userId,
      email: user.email,
      purpose: 'NEW_PASSWORD_REQUIRED',
      token_use: 'challenge',
      ...(portal ? { portal } : {}),
      iss: this.localIssuer,
      aud: this.clientId,
      jti,
      iat: nowSec,
      exp,
    };

    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const sig = createHmac('sha256', this.localSecret).update(signingInput).digest();
    return {
      token: `${signingInput}.${base64UrlEncode(sig)}`,
      jti,
      expiresAt: exp * 1000,
    };
  }

  private parseJwt(token: string): {
    header: { alg?: string; kid?: string; typ?: string };
    claims: JwtClaims;
    signingInput: string;
    signatureBuf: Buffer;
  } {
    const parts = token.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      throw new JwtVerificationError('Malformed JWT format.', 'INVALID_TOKEN', 401);
    }

    try {
      const header = JSON.parse(base64UrlDecodeToBuffer(parts[0]).toString('utf8')) as {
        alg?: string;
        kid?: string;
        typ?: string;
      };
      const claims = JSON.parse(base64UrlDecodeToBuffer(parts[1]).toString('utf8')) as JwtClaims;
      const signatureBuf = base64UrlDecodeToBuffer(parts[2]);
      return {
        header,
        claims,
        signingInput: `${parts[0]}.${parts[1]}`,
        signatureBuf,
      };
    } catch {
      throw new JwtVerificationError('Unable to decode JWT segments.', 'INVALID_TOKEN', 401);
    }
  }

  private async getCognitoPublicKey(kid: string): Promise<KeyObject> {
    const now = Date.now();
    if (now < this.cacheExpiresAt && this.cachedKeys.has(kid)) {
      return this.cachedKeys.get(kid)!;
    }

    const jwks = await this.jwksFetcher(this.jwksUrl);
    if (!jwks || !Array.isArray(jwks.keys)) {
      throw new JwtVerificationError('Invalid Cognito JWKS payload.', 'JWKS_INVALID', 401);
    }

    const nextMap = new Map<string, KeyObject>();
    for (const jwk of jwks.keys) {
      if (!jwk.kid) continue;
      try {
        const keyObj = createPublicKey({ key: jwk, format: 'jwk' });
        nextMap.set(jwk.kid, keyObj);
      } catch {
        // Ignore malformed JWK entries
      }
    }

    this.cachedKeys = nextMap;
    this.cacheExpiresAt = now + this.jwksCacheTtlMs;

    const matched = nextMap.get(kid);
    if (!matched) {
      throw new JwtVerificationError('Unknown Cognito signing key (kid).', 'UNKNOWN_KID', 401);
    }
    return matched;
  }

  private assertTimeClaims(claims: JwtClaims): number {
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp)) {
      throw new JwtVerificationError('JWT missing exp claim.', 'TOKEN_EXPIRED', 401);
    }
    if (nowSec >= claims.exp) {
      throw new JwtVerificationError('JWT has expired.', 'TOKEN_EXPIRED', 401);
    }
    if (typeof claims.nbf === 'number' && nowSec < claims.nbf) {
      throw new JwtVerificationError('JWT is not yet valid.', 'TOKEN_NOT_ACTIVE', 401);
    }
    return claims.exp * 1000;
  }

  private verifyHs256(signingInput: string, signatureBuf: Buffer): void {
    const expectedSig = createHmac('sha256', this.localSecret).update(signingInput).digest();
    if (
      signatureBuf.length !== expectedSig.length ||
      !timingSafeEqual(signatureBuf, expectedSig)
    ) {
      throw new JwtVerificationError('Invalid JWT signature.', 'INVALID_SIGNATURE', 401);
    }
  }

  public getRevocationKey(token: string, claims?: JwtClaims): string {
    if (claims && typeof claims.jti === 'string' && claims.jti.length > 0) {
      return `jti:${claims.jti}`;
    }
    return `sha256:${computeTokenHash(token)}`;
  }

  public async verifyAccessOrIdToken(token: string): Promise<VerifiedJwtResult> {
    const { header, claims, signingInput, signatureBuf } = this.parseJwt(token);

    if (header.alg === 'HS256') {
      this.verifyHs256(signingInput, signatureBuf);

      if (claims.iss !== this.localIssuer) {
        throw new JwtVerificationError('Invalid local token issuer.', 'INVALID_ISSUER', 401);
      }
      if (claims.aud !== this.clientId) {
        throw new JwtVerificationError('Invalid token audience.', 'INVALID_AUDIENCE', 401);
      }
      if (claims.token_use === 'challenge') {
        throw new JwtVerificationError(
          'Challenge token cannot be used as an API access token.',
          'INVALID_TOKEN_USE',
          401
        );
      }

      const expiresAtMs = this.assertTimeClaims(claims);
      const revocationKey = this.getRevocationKey(token, claims);
      if (this.db.isTokenRevoked(revocationKey)) {
        throw new JwtVerificationError('Token has been revoked.', 'TOKEN_REVOKED', 401);
      }

      return { claims, provider: 'local', revocationKey, expiresAtMs };
    }

    if (header.alg === 'RS256') {
      if (!header.kid) {
        throw new JwtVerificationError('Cognito JWT missing key id (kid).', 'MISSING_KID', 401);
      }

      const publicKey = await this.getCognitoPublicKey(header.kid);
      const validSig = verifySignature(
        'RSA-SHA256',
        Buffer.from(signingInput, 'utf8'),
        publicKey,
        signatureBuf
      );
      if (!validSig) {
        throw new JwtVerificationError('Invalid Cognito JWT signature.', 'INVALID_SIGNATURE', 401);
      }

      if (claims.iss !== this.expectedCognitoIssuer) {
        throw new JwtVerificationError('Invalid Cognito token issuer.', 'INVALID_ISSUER', 401);
      }

      if (claims.token_use === 'id') {
        if (claims.aud !== this.clientId) {
          throw new JwtVerificationError('Invalid Cognito ID token audience.', 'INVALID_AUDIENCE', 401);
        }
      } else if (claims.token_use === 'access') {
        if (claims.client_id !== this.clientId) {
          throw new JwtVerificationError(
            'Invalid Cognito access token client_id.',
            'INVALID_CLIENT_ID',
            401
          );
        }
      } else if (claims.aud !== this.clientId && claims.client_id !== this.clientId) {
        throw new JwtVerificationError('Invalid Cognito token audience/client_id.', 'INVALID_AUDIENCE', 401);
      }

      const expiresAtMs = this.assertTimeClaims(claims);
      const revocationKey = this.getRevocationKey(token, claims);
      if (this.db.isTokenRevoked(revocationKey)) {
        throw new JwtVerificationError('Token has been revoked.', 'TOKEN_REVOKED', 401);
      }

      return { claims, provider: 'cognito', revocationKey, expiresAtMs };
    }

    throw new JwtVerificationError('Unsupported JWT algorithm.', 'UNSUPPORTED_ALG', 401);
  }

  public verifyChallengeToken(token: string): {
    claims: JwtClaims;
    revocationKey: string;
    expiresAtMs: number;
  } {
    const { header, claims, signingInput, signatureBuf } = this.parseJwt(token);
    if (header.alg !== 'HS256') {
      throw new JwtVerificationError('Invalid challenge token algorithm.', 'INVALID_CHALLENGE', 401);
    }

    this.verifyHs256(signingInput, signatureBuf);

    if (
      claims.iss !== this.localIssuer ||
      claims.aud !== this.clientId ||
      claims.token_use !== 'challenge' ||
      claims.purpose !== 'NEW_PASSWORD_REQUIRED'
    ) {
      throw new JwtVerificationError('Invalid password challenge token.', 'INVALID_CHALLENGE', 401);
    }

    const expiresAtMs = this.assertTimeClaims(claims);
    const revocationKey = this.getRevocationKey(token, claims);
    if (this.db.isTokenRevoked(revocationKey)) {
      throw new JwtVerificationError(
        'Password challenge token has already been used or revoked.',
        'CHALLENGE_REVOKED',
        401
      );
    }

    return { claims, revocationKey, expiresAtMs };
  }

  public tryExtractRevocationInfo(token: string): { revocationKey: string; expiresAtMs: number; sub?: string } | null {
    try {
      const { claims } = this.parseJwt(token);
      const expMs =
        typeof claims.exp === 'number' && Number.isFinite(claims.exp)
          ? claims.exp * 1000
          : Date.now() + 8 * 60 * 60 * 1000;
      return {
        revocationKey: this.getRevocationKey(token, claims),
        expiresAtMs: expMs,
        sub: typeof claims.sub === 'string' ? claims.sub : undefined,
      };
    } catch {
      return null;
    }
  }
}

export function createJwtVerifier(db: LocalDb, options?: JwtVerifierOptions): JwtVerifier {
  return new JwtVerifier(db, options);
}
