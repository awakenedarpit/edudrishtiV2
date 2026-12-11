import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminUpdateUserAttributesCommand,
  CognitoIdentityProviderClient,
  DeliveryMediumType,
} from '@aws-sdk/client-cognito-identity-provider';
import { randomBytes, randomUUID } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type {
  AccountStatus,
  AdminPermission,
  BranchRecord,
  ExamType,
  PYQRecord,
  ResourceType,
  SemesterRecord,
  StudyGroupRecord,
  StudyMode,
  StudyResourceRecord,
  SubjectRecord,
  TutoringRequestRecord,
  TutorProfileRecord,
  UserRole,
} from '../types';
import {
  createJwtVerifier,
  JwtVerificationError,
  type JwtClaims,
  type JwtVerifier,
  type JwtVerifierOptions,
} from './jwtVerifier';
import {
  createLocalDb,
  hashPassword,
  sanitizeUser,
  verifyPassword,
  type LocalDb,
  type LocalUserRecord,
} from './localDb';
import { createLogger, loadLocalEnvFile, type LocalLogger } from './logger';

export type PortalType = 'super_admin' | 'admin' | 'student';

const ALL_ADMIN_PERMISSIONS: AdminPermission[] = [
  'manage_students',
  'manage_admins',
  'manage_pyqs',
  'manage_resources',
  'manage_academics',
  'view_audit_logs',
];

const DEFAULT_ADMIN_PERMISSIONS: AdminPermission[] = [
  'manage_students',
  'manage_pyqs',
  'manage_resources',
  'manage_academics',
  'view_audit_logs',
];

const RESTRICTED_PROFILE_FIELDS = [
  'role',
  'permissions',
  'status',
  'branch',
  'semester',
  'academicYear',
  'memberId',
  'studentId',
  'adminId',
  'userId',
  'email',
  'passwordHash',
  'mustChangePassword',
  'cognitoSub',
] as const;

const ALLOWED_STUDY_MODES: StudyMode[] = ['Online', 'In-Person', 'Hybrid'];
const VALID_PORTALS: PortalType[] = ['super_admin', 'admin', 'student'];
const PUBLIC_REGISTRATION_PATHS = new Set([
  '/auth/register',
  '/auth/signup',
  '/register',
  '/signup',
]);

export interface LocalServerOptions {
  port?: number;
  host?: string;
  dbPath?: string;
  logPath?: string;
  consoleLog?: boolean;
  allowedOrigins?: string[];
  cognitoProvisioningEnabled?: boolean;
  jwtOptions?: JwtVerifierOptions;
}

export interface LocalServerInstance {
  server: http.Server;
  db: LocalDb;
  logger: LocalLogger;
  jwtVerifier: JwtVerifier;
  start: () => Promise<{ port: number; url: string }>;
  close: () => Promise<void>;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ED';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatBytesLabel(bytes?: number): string {
  if (!bytes || bytes <= 0) return 'PDF';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function normalizeStatus(raw?: string): AccountStatus | undefined {
  if (!raw) return undefined;
  const upper = raw.trim().toUpperCase();
  if (upper === 'ACTIVE') return 'ACTIVE';
  if (upper === 'INACTIVE') return 'INACTIVE';
  return undefined;
}

function generateTemporaryPassword(): string {
  const randomPart = randomBytes(6).toString('base64url');
  return `Ed@${randomPart}9!`;
}

export function isStrongPassword(password: string): boolean {
  return (
    typeof password === 'string' &&
    password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /\d/.test(password)
  );
}

function isRoleAuthorizedForPortal(role: UserRole, portal: PortalType): boolean {
  if (portal === 'super_admin') return role === 'SUPER_ADMIN';
  if (portal === 'admin') return role === 'ADMIN';
  if (portal === 'student') return role === 'STUDENT';
  return false;
}

function readRequestBody(req: IncomingMessage, maxBytes = 1024 * 1024): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function parseJsonRequestBody<T = Record<string, unknown>>(
  req: IncomingMessage
): Promise<T | null> {
  const buf = await readRequestBody(req);
  const raw = buf.toString('utf8').trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function getClientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

function extractBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

async function syncCognitoCreateUser(params: {
  enabled: boolean;
  region: string;
  userPoolId: string;
  email: string;
  name: string;
  role: UserRole;
  memberId: string;
  branch?: string;
  temporaryPassword: string;
  suppressEmail?: boolean;
}): Promise<{ synced: boolean; cognitoSub?: string }> {
  if (!params.enabled) {
    return { synced: false };
  }
  const client = new CognitoIdentityProviderClient({ region: params.region });
  const attrs = [
    { Name: 'email', Value: params.email },
    { Name: 'email_verified', Value: 'true' },
    { Name: 'name', Value: params.name },
    { Name: 'custom:role', Value: params.role },
    { Name: 'custom:memberId', Value: params.memberId },
  ];
  if (params.branch) {
    attrs.push({ Name: 'custom:branch', Value: params.branch });
  }
  const created = await client.send(
    new AdminCreateUserCommand({
      UserPoolId: params.userPoolId,
      Username: params.email,
      TemporaryPassword: params.temporaryPassword,
      MessageAction: params.suppressEmail ? 'SUPPRESS' : undefined,
      DesiredDeliveryMediums: [DeliveryMediumType.EMAIL],
      UserAttributes: attrs,
    })
  );
  await client.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: params.userPoolId,
      Username: params.email,
      GroupName: params.role,
    })
  );
  const sub =
    created.User?.Attributes?.find((a) => a.Name === 'sub')?.Value ||
    created.User?.Username;
  return { synced: true, cognitoSub: sub };
}

async function syncCognitoUpdateUser(params: {
  enabled: boolean;
  region: string;
  userPoolId: string;
  email: string;
  previousRole?: UserRole;
  nextRole?: UserRole;
  nextStatus?: AccountStatus;
  previousStatus?: AccountStatus;
  attributes: Array<{ Name: string; Value: string }>;
}): Promise<void> {
  if (!params.enabled) return;
  const client = new CognitoIdentityProviderClient({ region: params.region });
  if (params.nextRole && params.previousRole && params.nextRole !== params.previousRole) {
    await client.send(
      new AdminRemoveUserFromGroupCommand({
        UserPoolId: params.userPoolId,
        Username: params.email,
        GroupName: params.previousRole,
      })
    );
    await client.send(
      new AdminAddUserToGroupCommand({
        UserPoolId: params.userPoolId,
        Username: params.email,
        GroupName: params.nextRole,
      })
    );
  }
  if (params.nextStatus && params.nextStatus !== params.previousStatus) {
    if (params.nextStatus === 'ACTIVE') {
      await client.send(
        new AdminEnableUserCommand({
          UserPoolId: params.userPoolId,
          Username: params.email,
        })
      );
    } else {
      await client.send(
        new AdminDisableUserCommand({
          UserPoolId: params.userPoolId,
          Username: params.email,
        })
      );
    }
  }
  if (params.attributes.length > 0) {
    await client.send(
      new AdminUpdateUserAttributesCommand({
        UserPoolId: params.userPoolId,
        Username: params.email,
        UserAttributes: params.attributes,
      })
    );
  }
}

export function createLocalServer(options: LocalServerOptions = {}): LocalServerInstance {
  const db = createLocalDb(options.dbPath);
  const logger = createLogger({
    logPath: options.logPath,
    consoleOutput: options.consoleLog,
  });
  const jwtVerifier = createJwtVerifier(db, options.jwtOptions);
  const cognitoProvisioningEnabled =
    options.cognitoProvisioningEnabled ??
    process.env.COGNITO_PROVISIONING_ENABLED === 'true';

  const defaultOrigins = [
    'http://localhost:5173',
    'http://localhost:4173',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:4173',
  ];
  const envOrigins = (process.env.ALLOWED_ORIGINS || process.env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const allowedOrigins = options.allowedOrigins || Array.from(new Set([...defaultOrigins, ...envOrigins]));

  function applyCorsAndSecurityHeaders(req: IncomingMessage, res: ServerResponse): void {
    const reqOrigin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    if (allowedOrigins.includes('*')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (reqOrigin && allowedOrigins.includes(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigins[0] || 'http://localhost:5173');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
  }

  function sendJson(
    req: IncomingMessage,
    res: ServerResponse,
    statusCode: number,
    payload: unknown
  ): void {
    applyCorsAndSecurityHeaders(req, res);
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(payload));
  }

  function sendError(
    req: IncomingMessage,
    res: ServerResponse,
    statusCode: number,
    code: string,
    message: string,
    extra: Record<string, unknown> = {}
  ): void {
    sendJson(req, res, statusCode, {
      code,
      error: message,
      message,
      ...extra,
    });
  }

  async function authenticateRequest(
    req: IncomingMessage,
    res: ServerResponse
  ): Promise<{ user: LocalUserRecord; claims: JwtClaims; token: string; revocationKey: string; expiresAtMs: number } | null> {
    const token = extractBearerToken(req);
    if (!token) {
      sendError(req, res, 401, 'UNAUTHORIZED', 'Missing Bearer authorization token.');
      return null;
    }

    let verified;
    try {
      verified = await jwtVerifier.verifyAccessOrIdToken(token);
    } catch (err) {
      const jwtErr =
        err instanceof JwtVerificationError
          ? err
          : new JwtVerificationError('Invalid authentication token.', 'INVALID_TOKEN', 401);
      logger.security('AUTH_TOKEN_REJECTED', jwtErr.message, {
        method: req.method,
        path: req.url,
        statusCode: jwtErr.statusCode,
        ip: getClientIp(req),
        meta: { code: jwtErr.code },
      });
      sendError(req, res, jwtErr.statusCode, jwtErr.code, jwtErr.message);
      return null;
    }

    const sub = typeof verified.claims.sub === 'string' ? verified.claims.sub : '';
    const email =
      typeof verified.claims.email === 'string'
        ? verified.claims.email.toLowerCase()
        : '';

    let user = sub ? db.findUserById(sub) : undefined;
    if (!user && email) {
      user = db.findUserByEmail(email);
    }

    if (!user) {
      logger.security('AUTH_USER_NOT_PROVISIONED', 'Authenticated JWT user not found in directory.', {
        method: req.method,
        path: req.url,
        statusCode: 403,
        ip: getClientIp(req),
        meta: { sub, email },
      });
      sendError(
        req,
        res,
        403,
        'USER_NOT_PROVISIONED',
        'User account is not provisioned in EduDrishti directory.'
      );
      return null;
    }

    if (user.status !== 'ACTIVE') {
      logger.security('AUTH_DEACTIVATED_ACCESS_BLOCKED', 'Deactivated user attempted API access.', {
        actorId: user.userId,
        actorRole: user.role,
        method: req.method,
        path: req.url,
        statusCode: 403,
        ip: getClientIp(req),
      });
      sendError(
        req,
        res,
        403,
        'ACCOUNT_DEACTIVATED',
        'Your account has been deactivated by an administrator.'
      );
      return null;
    }

    return {
      user,
      claims: verified.claims,
      token,
      revocationKey: verified.revocationKey,
      expiresAtMs: verified.expiresAtMs,
    };
  }

  function requireRoleGuard(
    req: IncomingMessage,
    res: ServerResponse,
    user: LocalUserRecord,
    allowedRoles: UserRole[]
  ): boolean {
    if (allowedRoles.includes(user.role)) return true;
    logger.security('RBAC_ROLE_DENIED', `Role ${user.role} denied on ${req.method} ${req.url}`, {
      actorId: user.userId,
      actorRole: user.role,
      method: req.method,
      path: req.url,
      statusCode: 403,
      ip: getClientIp(req),
      meta: { requiredRoles: allowedRoles },
    });
    sendError(
      req,
      res,
      403,
      'FORBIDDEN_ROLE',
      `Role '${user.role}' is not authorized for this action. Required: ${allowedRoles.join(' or ')}.`
    );
    return false;
  }

  function requirePermissionGuard(
    req: IncomingMessage,
    res: ServerResponse,
    user: LocalUserRecord,
    permission: AdminPermission
  ): boolean {
    if (user.role === 'SUPER_ADMIN') return true;
    if (user.role !== 'ADMIN') {
      logger.security('RBAC_ADMIN_REQUIRED', `Non-admin ${user.role} blocked from ${req.url}`, {
        actorId: user.userId,
        actorRole: user.role,
        method: req.method,
        path: req.url,
        statusCode: 403,
        ip: getClientIp(req),
      });
      sendError(req, res, 403, 'FORBIDDEN', 'Administrator privileges required.');
      return false;
    }
    const perms = user.permissions || [];
    if (!perms.includes(permission)) {
      logger.security('RBAC_PERMISSION_DENIED', `Admin missing permission '${permission}'`, {
        actorId: user.userId,
        actorRole: user.role,
        method: req.method,
        path: req.url,
        statusCode: 403,
        ip: getClientIp(req),
        meta: { requiredPermission: permission },
      });
      sendError(
        req,
        res,
        403,
        'FORBIDDEN_PERMISSION',
        `Missing required administrator permission: '${permission}'.`
      );
      return false;
    }
    return true;
  }

  function getServerBaseUrl(req: IncomingMessage): string {
    const host = req.headers.host || 'localhost:4000';
    return `http://${host}`;
  }

  async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = (req.method || 'GET').toUpperCase();
    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';
    const ip = getClientIp(req);

    if (method === 'OPTIONS') {
      applyCorsAndSecurityHeaders(req, res);
      res.statusCode = 204;
      res.end();
      return;
    }

    // -----------------------------------------------------------------------
    // 1. Health Check
    // -----------------------------------------------------------------------
    if (method === 'GET' && pathname === '/health') {
      sendJson(req, res, 200, {
        ok: true,
        mode: 'local',
        cognitoPoolId: jwtVerifier.userPoolId,
        region: jwtVerifier.region,
      });
      return;
    }

    // -----------------------------------------------------------------------
    // 2. Disabled Public Registration Routes (Strict 403)
    // -----------------------------------------------------------------------
    if (PUBLIC_REGISTRATION_PATHS.has(pathname)) {
      logger.security('PUBLIC_REGISTRATION_BLOCKED', 'Blocked attempt to access public registration endpoint.', {
        method,
        path: pathname,
        statusCode: 403,
        ip,
      });
      sendError(
        req,
        res,
        403,
        'PUBLIC_REGISTRATION_DISABLED',
        'Public registration is disabled. Accounts must be created by an authorized administrator.'
      );
      return;
    }

    // -----------------------------------------------------------------------
    // 3. Local Auth Routes
    // -----------------------------------------------------------------------
    if (method === 'POST' && pathname === '/auth/local-login') {
      const body = await parseJsonRequestBody<{
        identifier?: string;
        email?: string;
        username?: string;
        password?: string;
        portal?: PortalType;
      }>(req);

      const identifier = (body?.identifier || body?.email || body?.username || '').trim();
      const password = body?.password || '';
      const portal = body?.portal;

      if (!identifier || !password) {
        sendError(req, res, 400, 'BAD_REQUEST', 'identifier and password are required.');
        return;
      }

      if (portal !== undefined && !VALID_PORTALS.includes(portal)) {
        sendError(
          req,
          res,
          400,
          'INVALID_PORTAL',
          `portal must be one of: ${VALID_PORTALS.join(', ')}.`
        );
        return;
      }

      const user = db.findUserByIdentifier(identifier);
      if (!user || !verifyPassword(password, user.passwordHash)) {
        logger.security('AUTH_LOGIN_FAILED', 'Invalid login credentials supplied.', {
          method,
          path: pathname,
          statusCode: 401,
          ip,
          meta: { identifier, portal: portal || 'unspecified' },
        });
        sendError(req, res, 401, 'INVALID_CREDENTIALS', 'Invalid email/member ID or password.');
        return;
      }

      if (user.status !== 'ACTIVE') {
        logger.security('AUTH_DEACTIVATED_LOGIN_BLOCKED', 'Deactivated user attempted login.', {
          actorId: user.userId,
          actorRole: user.role,
          method,
          path: pathname,
          statusCode: 403,
          ip,
        });
        sendError(
          req,
          res,
          403,
          'ACCOUNT_DEACTIVATED',
          'Your account has been deactivated by an administrator.'
        );
        return;
      }

      if (portal && !isRoleAuthorizedForPortal(user.role, portal)) {
        logger.security('PORTAL_UNAUTHORIZED', `User role ${user.role} attempted login to ${portal} portal.`, {
          actorId: user.userId,
          actorRole: user.role,
          method,
          path: pathname,
          statusCode: 403,
          ip,
          meta: { requiredPortal: portal, actualRole: user.role },
        });
        sendError(
          req,
          res,
          403,
          'PORTAL_UNAUTHORIZED',
          `Your account role (${user.role}) is not authorized for the ${portal} portal.`,
          { requiredPortal: portal, actualRole: user.role }
        );
        return;
      }

      if (user.mustChangePassword) {
        const challenge = jwtVerifier.signChallengeToken(user, portal);
        logger.info('AUTH_CHALLENGE_ISSUED', 'Issued NEW_PASSWORD_REQUIRED challenge.', {
          actorId: user.userId,
          actorRole: user.role,
          method,
          path: pathname,
          statusCode: 200,
          ip,
        });
        sendJson(req, res, 200, {
          challengeName: 'NEW_PASSWORD_REQUIRED',
          challengeToken: challenge.token,
          username: user.email,
          ...(portal ? { portal } : {}),
        });
        return;
      }

      const now = new Date().toISOString();
      user.lastLoginAt = now;
      user.updatedAt = now;
      db.save();

      const signed = jwtVerifier.signLocalToken(user);
      db.appendAuditLog({
        actorId: user.userId,
        actorName: user.name,
        actorRole: user.role,
        action: `Signed in via local portal${portal ? ` (${portal})` : ''}`,
        target: user.email,
        category: 'auth',
      });
      logger.info('AUTH_LOGIN_SUCCESS', 'User signed in successfully.', {
        actorId: user.userId,
        actorRole: user.role,
        method,
        path: pathname,
        statusCode: 200,
        ip,
      });

      sendJson(req, res, 200, {
        token: signed.token,
        idToken: signed.token,
        accessToken: signed.token,
        expiresAt: signed.expiresAt,
        user: sanitizeUser(user),
      });
      return;
    }

    if (method === 'POST' && pathname === '/auth/complete-new-password') {
      const body = await parseJsonRequestBody<{
        challengeToken?: string;
        session?: string;
        newPassword?: string;
        portal?: PortalType;
      }>(req);

      const challengeToken = (body?.challengeToken || body?.session || '').trim();
      const newPassword = body?.newPassword || '';

      if (!challengeToken || !newPassword) {
        sendError(
          req,
          res,
          400,
          'BAD_REQUEST',
          'challengeToken and newPassword are required.'
        );
        return;
      }

      let verifiedChallenge;
      try {
        verifiedChallenge = jwtVerifier.verifyChallengeToken(challengeToken);
      } catch (err) {
        const jwtErr =
          err instanceof JwtVerificationError
            ? err
            : new JwtVerificationError('Invalid password challenge token.', 'INVALID_CHALLENGE', 401);
        sendError(req, res, jwtErr.statusCode, jwtErr.code, jwtErr.message);
        return;
      }

      if (!isStrongPassword(newPassword)) {
        sendError(
          req,
          res,
          400,
          'WEAK_PASSWORD',
          'Password must be at least 8 characters and include uppercase, lowercase, and a number.'
        );
        return;
      }

      const sub = typeof verifiedChallenge.claims.sub === 'string' ? verifiedChallenge.claims.sub : '';
      const user = sub ? db.findUserById(sub) : undefined;
      if (!user) {
        sendError(req, res, 404, 'USER_NOT_FOUND', 'Account not found.');
        return;
      }

      if (user.status !== 'ACTIVE') {
        sendError(
          req,
          res,
          403,
          'ACCOUNT_DEACTIVATED',
          'Your account has been deactivated by an administrator.'
        );
        return;
      }

      const requestedPortal = body?.portal || (verifiedChallenge.claims.portal as PortalType | undefined);
      if (requestedPortal !== undefined) {
        if (!VALID_PORTALS.includes(requestedPortal)) {
          sendError(
            req,
            res,
            400,
            'INVALID_PORTAL',
            `portal must be one of: ${VALID_PORTALS.join(', ')}.`
          );
          return;
        }
        if (!isRoleAuthorizedForPortal(user.role, requestedPortal)) {
          sendError(
            req,
            res,
            403,
            'PORTAL_UNAUTHORIZED',
            `Your account role (${user.role}) is not authorized for the ${requestedPortal} portal.`,
            { requiredPortal: requestedPortal, actualRole: user.role }
          );
          return;
        }
      }

      const now = new Date().toISOString();
      user.passwordHash = hashPassword(newPassword);
      user.mustChangePassword = false;
      user.lastLoginAt = now;
      user.updatedAt = now;
      db.save();

      // Single-use challenge token revocation
      db.revokeToken(
        verifiedChallenge.revocationKey,
        verifiedChallenge.expiresAtMs,
        user.userId
      );

      const signed = jwtVerifier.signLocalToken(user);
      db.appendAuditLog({
        actorId: user.userId,
        actorName: user.name,
        actorRole: user.role,
        action: 'Completed first-login password setup',
        target: user.email,
        category: 'auth',
      });
      logger.info('AUTH_CHALLENGE_COMPLETED', 'User completed NEW_PASSWORD_REQUIRED challenge.', {
        actorId: user.userId,
        actorRole: user.role,
        method,
        path: pathname,
        statusCode: 200,
        ip,
      });

      sendJson(req, res, 200, {
        token: signed.token,
        idToken: signed.token,
        accessToken: signed.token,
        expiresAt: signed.expiresAt,
        user: sanitizeUser(user),
      });
      return;
    }

    if (method === 'POST' && pathname === '/auth/logout') {
      const token = extractBearerToken(req);
      if (token) {
        const info = jwtVerifier.tryExtractRevocationInfo(token);
        if (info) {
          db.revokeToken(info.revocationKey, info.expiresAtMs, info.sub);
          const actor = info.sub ? db.findUserById(info.sub) : undefined;
          if (actor) {
            db.appendAuditLog({
              actorId: actor.userId,
              actorName: actor.name,
              actorRole: actor.role,
              action: 'Signed out of EduDrishti session',
              target: actor.email,
              category: 'auth',
            });
          }
          logger.info('AUTH_LOGOUT', 'Bearer token revoked on logout.', {
            actorId: actor?.userId || info.sub,
            actorRole: actor?.role,
            method,
            path: pathname,
            statusCode: 200,
            ip,
          });
        }
      }
      sendJson(req, res, 200, { ok: true, message: 'Signed out successfully.' });
      return;
    }

    if (method === 'POST' && pathname === '/auth/change-password') {
      const auth = await authenticateRequest(req, res);
      if (!auth) return;

      const body = await parseJsonRequestBody<{
        currentPassword?: string;
        oldPassword?: string;
        newPassword?: string;
      }>(req);

      const currentPassword = body?.currentPassword ?? body?.oldPassword ?? '';
      const newPassword = body?.newPassword ?? '';

      if (!currentPassword || !newPassword) {
        sendError(
          req,
          res,
          400,
          'BAD_REQUEST',
          'currentPassword and newPassword are required.'
        );
        return;
      }

      if (!auth.user.passwordHash) {
        sendError(
          req,
          res,
          400,
          'COGNITO_MANAGED_PASSWORD',
          'This account uses external Cognito password management.'
        );
        return;
      }

      if (!verifyPassword(currentPassword, auth.user.passwordHash)) {
        logger.security('AUTH_CHANGE_PASSWORD_FAILED', 'Incorrect current password supplied.', {
          actorId: auth.user.userId,
          actorRole: auth.user.role,
          method,
          path: pathname,
          statusCode: 401,
          ip,
        });
        sendError(req, res, 401, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
        return;
      }

      if (currentPassword === newPassword) {
        sendError(
          req,
          res,
          400,
          'SAME_PASSWORD',
          'New password must be different from your current password.'
        );
        return;
      }

      if (!isStrongPassword(newPassword)) {
        sendError(
          req,
          res,
          400,
          'WEAK_PASSWORD',
          'Password must be at least 8 characters and include uppercase, lowercase, and a number.'
        );
        return;
      }

      auth.user.passwordHash = hashPassword(newPassword);
      auth.user.mustChangePassword = false;
      auth.user.updatedAt = new Date().toISOString();
      db.save();

      db.appendAuditLog({
        actorId: auth.user.userId,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        action: 'Changed account password',
        target: auth.user.email,
        category: 'auth',
      });
      logger.info('AUTH_PASSWORD_CHANGED', 'User changed password successfully.', {
        actorId: auth.user.userId,
        actorRole: auth.user.role,
        method,
        path: pathname,
        statusCode: 200,
        ip,
      });

      sendJson(req, res, 200, { ok: true, message: 'Password updated successfully.' });
      return;
    }

    if (method === 'GET' && pathname === '/auth/me') {
      const auth = await authenticateRequest(req, res);
      if (!auth) return;

      const portalParam = parsedUrl.searchParams.get('portal') as PortalType | null;
      if (portalParam) {
        if (!VALID_PORTALS.includes(portalParam)) {
          sendError(
            req,
            res,
            400,
            'INVALID_PORTAL',
            `portal must be one of: ${VALID_PORTALS.join(', ')}.`
          );
          return;
        }
        if (!isRoleAuthorizedForPortal(auth.user.role, portalParam)) {
          logger.security('PORTAL_UNAUTHORIZED', `User role ${auth.user.role} rejected for portal ${portalParam} on /auth/me.`, {
            actorId: auth.user.userId,
            actorRole: auth.user.role,
            method,
            path: pathname,
            statusCode: 403,
            ip,
            meta: { requiredPortal: portalParam, actualRole: auth.user.role },
          });
          sendError(
            req,
            res,
            403,
            'PORTAL_UNAUTHORIZED',
            `Your account role (${auth.user.role}) is not authorized for the ${portalParam} portal.`,
            { requiredPortal: portalParam, actualRole: auth.user.role }
          );
          return;
        }
      }

      const now = new Date().toISOString();
      auth.user.lastLoginAt = now;
      db.save();

      sendJson(req, res, 200, { user: sanitizeUser(auth.user) });
      return;
    }

    if ((method === 'PATCH' || method === 'PUT') && pathname === '/auth/profile') {
      const auth = await authenticateRequest(req, res);
      if (!auth) return;

      const rawBody = await parseJsonRequestBody<Record<string, unknown>>(req);
      if (!rawBody) {
        sendError(req, res, 400, 'BAD_REQUEST', 'Invalid or empty JSON request body.');
        return;
      }

      const attemptedRestricted = RESTRICTED_PROFILE_FIELDS.filter(
        (field) => field in rawBody && rawBody[field] !== undefined
      );
      if (attemptedRestricted.length > 0) {
        logger.security(
          'ROLE_ELEVATION_ATTEMPT',
          `Blocked attempt by ${auth.user.email} to modify restricted fields: ${attemptedRestricted.join(', ')}`,
          {
            actorId: auth.user.userId,
            actorRole: auth.user.role,
            method,
            path: pathname,
            statusCode: 403,
            ip,
            meta: { attemptedRestricted },
          }
        );
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Blocked unauthorized self-modification attempt (${attemptedRestricted.join(', ')})`,
          target: auth.user.email,
          category: 'auth',
        });
        sendError(
          req,
          res,
          403,
          'ROLE_ELEVATION_FORBIDDEN',
          'Unauthorized role or privilege modification.'
        );
        return;
      }

      if (
        rawBody.studyMode !== undefined &&
        !ALLOWED_STUDY_MODES.includes(rawBody.studyMode as StudyMode)
      ) {
        sendError(
          req,
          res,
          400,
          'BAD_REQUEST',
          `studyMode must be one of: ${ALLOWED_STUDY_MODES.join(', ')}.`
        );
        return;
      }

      const arrayFields = [
        'subjects',
        'skills',
        'studyPreferences',
        'availabilitySlots',
      ] as const;
      for (const field of arrayFields) {
        if (rawBody[field] !== undefined) {
          if (!Array.isArray(rawBody[field])) {
            sendError(req, res, 400, 'BAD_REQUEST', `${field} must be an array of strings.`);
            return;
          }
          auth.user[field] = (rawBody[field] as unknown[])
            .map((v) => String(v).trim())
            .filter(Boolean);
        }
      }

      if (rawBody.bio !== undefined) {
        auth.user.bio = String(rawBody.bio).slice(0, 1000);
      }
      if (rawBody.studyMode !== undefined) {
        auth.user.studyMode = rawBody.studyMode as StudyMode;
      }
      if (rawBody.isTutor !== undefined) {
        auth.user.isTutor = Boolean(rawBody.isTutor);
      }
      if (rawBody.notificationsEnabled !== undefined) {
        auth.user.notificationsEnabled = Boolean(rawBody.notificationsEnabled);
      }
      if (rawBody.emailDigestEnabled !== undefined) {
        auth.user.emailDigestEnabled = Boolean(rawBody.emailDigestEnabled);
      }

      auth.user.updatedAt = new Date().toISOString();
      db.save();

      db.appendAuditLog({
        actorId: auth.user.userId,
        actorName: auth.user.name,
        actorRole: auth.user.role,
        action: 'Updated personal profile preferences',
        target: auth.user.email,
        category: 'auth',
      });

      sendJson(req, res, 200, { user: sanitizeUser(auth.user) });
      return;
    }

    // -----------------------------------------------------------------------
    // 4. Local Mock S3 Upload/Download Endpoints (for local-first file flow)
    // -----------------------------------------------------------------------
    if (method === 'PUT' && pathname.startsWith('/local-upload/')) {
      const s3Key = decodeURIComponent(pathname.slice('/local-upload/'.length));
      const body = await readRequestBody(req, 10 * 1024 * 1024);
      const snapshot = db.getSnapshot();
      snapshot.uploadedFiles[s3Key] = {
        s3Key,
        contentType: String(req.headers['content-type'] || 'application/pdf'),
        sizeBytes: body.length,
        uploadedAt: new Date().toISOString(),
      };
      db.save();
      sendJson(req, res, 200, { ok: true, s3Key });
      return;
    }

    if (method === 'GET' && pathname.startsWith('/local-files/')) {
      const fileName = pathSafeBasename(decodeURIComponent(pathname.slice('/local-files/'.length)));
      applyCorsAndSecurityHeaders(req, res);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
      const minimalPdf = `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`;
      res.end(minimalPdf);
      return;
    }

    // All remaining routes require an authenticated active user
    const auth = await authenticateRequest(req, res);
    if (!auth) return;

    // -----------------------------------------------------------------------
    // 5. Admin Student Management (/admin/students)
    // -----------------------------------------------------------------------
    if (pathname === '/admin/students' || pathname.startsWith('/admin/students/')) {
      if (!requirePermissionGuard(req, res, auth.user, 'manage_students')) return;
      const targetUserId =
        pathname.length > '/admin/students/'.length
          ? decodeURIComponent(pathname.slice('/admin/students/'.length))
          : undefined;

      if (method === 'GET' && !targetUserId) {
        let students = db.getSnapshot().users.filter((u) => u.role === 'STUDENT');
        const branch = parsedUrl.searchParams.get('branch');
        const semester = parsedUrl.searchParams.get('semester');
        const status = parsedUrl.searchParams.get('status');
        const search = parsedUrl.searchParams.get('search');

        if (branch) {
          students = students.filter((s) => s.branch?.toLowerCase() === branch.toLowerCase());
        }
        if (semester) {
          const semNum = Number(semester);
          students = students.filter((s) => s.semester === semNum);
        }
        if (status) {
          const norm = normalizeStatus(status);
          if (norm) students = students.filter((s) => s.status === norm);
        }
        if (search) {
          const q = search.toLowerCase();
          students = students.filter(
            (s) =>
              s.name.toLowerCase().includes(q) ||
              s.email.toLowerCase().includes(q) ||
              s.memberId.toLowerCase().includes(q)
          );
        }

        students.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        sendJson(req, res, 200, {
          students: students.map(sanitizeUser),
          count: students.length,
        });
        return;
      }

      if (method === 'POST' && !targetUserId) {
        const body = await parseJsonRequestBody<Record<string, unknown>>(req);
        if (!body) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Invalid JSON body.');
          return;
        }

        if (
          (body.role !== undefined && body.role !== 'STUDENT') ||
          body.permissions !== undefined
        ) {
          logger.security('ROLE_ELEVATION_ATTEMPT', 'Blocked non-student role creation via /admin/students.', {
            actorId: auth.user.userId,
            actorRole: auth.user.role,
            method,
            path: pathname,
            statusCode: 403,
            ip,
          });
          sendError(
            req,
            res,
            403,
            'ROLE_ELEVATION_FORBIDDEN',
            'Cannot create ADMIN or SUPER_ADMIN accounts via the student endpoint.'
          );
          return;
        }

        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
        const memberIdRaw =
          typeof body.memberId === 'string'
            ? body.memberId
            : typeof body.studentId === 'string'
              ? body.studentId
              : '';
        const memberId = memberIdRaw.trim();
        const branch = typeof body.branch === 'string' ? body.branch.trim() : '';
        const semester = Number(body.semester);
        const academicYear =
          typeof body.academicYear === 'string' && body.academicYear.trim()
            ? body.academicYear.trim()
            : `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`;

        if (!name || !email || !memberId || !branch || !Number.isFinite(semester)) {
          sendError(
            req,
            res,
            400,
            'BAD_REQUEST',
            'name, email, memberId (or studentId), branch, and semester are required.'
          );
          return;
        }

        if (db.findUserByEmail(email)) {
          sendError(req, res, 409, 'CONFLICT', `A user with email '${email}' already exists.`);
          return;
        }
        if (db.findUserByMemberId(memberId)) {
          sendError(req, res, 409, 'CONFLICT', `A user with member ID '${memberId}' already exists.`);
          return;
        }

        const tempPassword =
          typeof body.temporaryPassword === 'string' && body.temporaryPassword.trim()
            ? body.temporaryPassword.trim()
            : generateTemporaryPassword();

        if (tempPassword.length < 8) {
          sendError(
            req,
            res,
            400,
            'WEAK_PASSWORD',
            'temporaryPassword must be at least 8 characters.'
          );
          return;
        }

        const cognitoSync = await syncCognitoCreateUser({
          enabled: cognitoProvisioningEnabled,
          region: jwtVerifier.region,
          userPoolId: jwtVerifier.userPoolId,
          email,
          name,
          role: 'STUDENT',
          memberId,
          branch,
          temporaryPassword: tempPassword,
          suppressEmail: body.sendInviteEmail === false,
        });

        const userId = cognitoSync.cognitoSub || randomUUID();
        const now = new Date().toISOString();
        const studentRecord: LocalUserRecord = {
          userId,
          ...(cognitoSync.cognitoSub ? { cognitoSub: cognitoSync.cognitoSub } : {}),
          email,
          name,
          avatarInitials: getInitials(name),
          role: 'STUDENT',
          status: normalizeStatus(typeof body.status === 'string' ? body.status : undefined) || 'ACTIVE',
          memberId,
          branch,
          semester,
          academicYear,
          bio: typeof body.bio === 'string' ? body.bio.trim() : '',
          subjects: Array.isArray(body.subjects)
            ? body.subjects.map((v) => String(v).trim()).filter(Boolean)
            : [],
          skills: Array.isArray(body.skills)
            ? body.skills.map((v) => String(v).trim()).filter(Boolean)
            : [],
          studyPreferences: [],
          studyMode:
            typeof body.studyMode === 'string' &&
            ALLOWED_STUDY_MODES.includes(body.studyMode as StudyMode)
              ? (body.studyMode as StudyMode)
              : 'Hybrid',
          availabilitySlots: Array.isArray(body.availabilitySlots)
            ? body.availabilitySlots.map((v) => String(v).trim()).filter(Boolean)
            : [],
          isTutor: Boolean(body.isTutor),
          notificationsEnabled: true,
          emailDigestEnabled: true,
          passwordHash: hashPassword(tempPassword),
          mustChangePassword: true,
          createdAt: now,
          updatedAt: now,
          createdBy: auth.user.userId,
        };

        db.getSnapshot().users.push(studentRecord);
        db.save();

        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Provisioned student account (${memberId})`,
          target: email,
          category: 'student',
          metadata: { branch, semester, cognitoSynced: cognitoSync.synced },
        });
        logger.info('STUDENT_PROVISIONED', `Provisioned student ${memberId}`, {
          actorId: auth.user.userId,
          actorRole: auth.user.role,
          method,
          path: pathname,
          statusCode: 201,
          ip,
        });

        sendJson(req, res, 201, {
          student: sanitizeUser(studentRecord),
          inviteSent: false,
          message:
            'Student account provisioned. Share temporary setup instructions securely; the student must set a permanent password on first login.',
          setupInstructions: {
            loginIdentifier: email,
            memberId,
            mustChangePassword: true,
            cognitoSynced: cognitoSync.synced,
          },
        });
        return;
      }

      if ((method === 'PATCH' || method === 'PUT') && targetUserId) {
        const existing = db.findUserById(targetUserId);
        if (!existing || existing.role !== 'STUDENT') {
          sendError(req, res, 404, 'NOT_FOUND', 'Student account not found.');
          return;
        }

        const body = await parseJsonRequestBody<Record<string, unknown>>(req);
        if (!body) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Invalid JSON body.');
          return;
        }

        if (
          (body.role !== undefined && body.role !== 'STUDENT') ||
          body.permissions !== undefined
        ) {
          sendError(
            req,
            res,
            403,
            'ROLE_ELEVATION_FORBIDDEN',
            'Cannot elevate a student role or grant admin permissions via /admin/students.'
          );
          return;
        }

        const nextStatus =
          typeof body.status === 'string' ? normalizeStatus(body.status) : undefined;
        if (body.status !== undefined && !nextStatus) {
          sendError(req, res, 400, 'BAD_REQUEST', 'status must be ACTIVE or INACTIVE.');
          return;
        }

        const cognitoAttrs: Array<{ Name: string; Value: string }> = [];
        if (typeof body.name === 'string' && body.name.trim()) {
          existing.name = body.name.trim();
          existing.avatarInitials = getInitials(existing.name);
          cognitoAttrs.push({ Name: 'name', Value: existing.name });
        }
        if (typeof body.branch === 'string' && body.branch.trim()) {
          existing.branch = body.branch.trim();
          cognitoAttrs.push({ Name: 'custom:branch', Value: existing.branch });
        }
        if (body.semester !== undefined) {
          existing.semester = Number(body.semester);
        }
        if (typeof body.academicYear === 'string' && body.academicYear.trim()) {
          existing.academicYear = body.academicYear.trim();
        }
        const memberIdUpdate =
          typeof body.memberId === 'string'
            ? body.memberId.trim()
            : typeof body.studentId === 'string'
              ? body.studentId.trim()
              : '';
        if (memberIdUpdate) {
          existing.memberId = memberIdUpdate;
          cognitoAttrs.push({ Name: 'custom:memberId', Value: memberIdUpdate });
        }
        if (typeof body.bio === 'string') existing.bio = body.bio;
        if (Array.isArray(body.subjects)) {
          existing.subjects = body.subjects.map((v) => String(v).trim()).filter(Boolean);
        }
        if (Array.isArray(body.skills)) {
          existing.skills = body.skills.map((v) => String(v).trim()).filter(Boolean);
        }
        if (Array.isArray(body.studyPreferences)) {
          existing.studyPreferences = body.studyPreferences
            .map((v) => String(v).trim())
            .filter(Boolean);
        }
        if (
          typeof body.studyMode === 'string' &&
          ALLOWED_STUDY_MODES.includes(body.studyMode as StudyMode)
        ) {
          existing.studyMode = body.studyMode as StudyMode;
        }
        if (Array.isArray(body.availabilitySlots)) {
          existing.availabilitySlots = body.availabilitySlots
            .map((v) => String(v).trim())
            .filter(Boolean);
        }
        if (body.isTutor !== undefined) existing.isTutor = Boolean(body.isTutor);

        const prevStatus = existing.status;
        if (nextStatus && nextStatus !== existing.status) {
          existing.status = nextStatus;
        }

        await syncCognitoUpdateUser({
          enabled: cognitoProvisioningEnabled,
          region: jwtVerifier.region,
          userPoolId: jwtVerifier.userPoolId,
          email: existing.email,
          previousStatus: prevStatus,
          nextStatus,
          attributes: cognitoAttrs,
        });

        existing.updatedAt = new Date().toISOString();
        db.save();

        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action:
            nextStatus && nextStatus !== prevStatus
              ? `Set student account status to ${nextStatus}`
              : 'Updated student account profile',
          target: existing.email,
          category: 'student',
        });

        sendJson(req, res, 200, { student: sanitizeUser(existing) });
        return;
      }
    }

    // -----------------------------------------------------------------------
    // 6. Admin Account Management (/admin/admins) — STRICTLY SUPER_ADMIN ONLY
    // -----------------------------------------------------------------------
    if (pathname === '/admin/admins' || pathname.startsWith('/admin/admins/')) {
      if (!requireRoleGuard(req, res, auth.user, ['SUPER_ADMIN'])) return;
      if (!requirePermissionGuard(req, res, auth.user, 'manage_admins')) return;

      const targetUserId =
        pathname.length > '/admin/admins/'.length
          ? decodeURIComponent(pathname.slice('/admin/admins/'.length))
          : undefined;

      if (method === 'GET' && !targetUserId) {
        const admins = db
          .getSnapshot()
          .users.filter((u) => u.role === 'SUPER_ADMIN' || u.role === 'ADMIN')
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map(sanitizeUser);
        sendJson(req, res, 200, { admins, count: admins.length });
        return;
      }

      if (method === 'POST' && !targetUserId) {
        const body = await parseJsonRequestBody<{
          name?: string;
          email?: string;
          memberId?: string;
          adminId?: string;
          role?: 'ADMIN' | 'SUPER_ADMIN';
          permissions?: AdminPermission[];
          status?: string;
          temporaryPassword?: string;
        }>(req);

        if (!body) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Invalid JSON body.');
          return;
        }

        const name = body.name?.trim() || '';
        const email = body.email?.trim().toLowerCase() || '';
        const memberId = (body.memberId || body.adminId || '').trim();
        const role: 'ADMIN' | 'SUPER_ADMIN' =
          body.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN';

        if (body.role !== undefined && body.role !== 'ADMIN' && body.role !== 'SUPER_ADMIN') {
          sendError(req, res, 400, 'BAD_REQUEST', 'role must be ADMIN or SUPER_ADMIN.');
          return;
        }

        if (!name || !email || !memberId) {
          sendError(
            req,
            res,
            400,
            'BAD_REQUEST',
            'name, email, and memberId (or adminId) are required.'
          );
          return;
        }

        if (db.findUserByEmail(email)) {
          sendError(req, res, 409, 'CONFLICT', `A user with email '${email}' already exists.`);
          return;
        }
        if (db.findUserByMemberId(memberId)) {
          sendError(req, res, 409, 'CONFLICT', `A user with member ID '${memberId}' already exists.`);
          return;
        }

        const tempPassword = body.temporaryPassword?.trim() || generateTemporaryPassword();
        if (tempPassword.length < 8) {
          sendError(
            req,
            res,
            400,
            'WEAK_PASSWORD',
            'temporaryPassword must be at least 8 characters.'
          );
          return;
        }

        const permissions =
          role === 'SUPER_ADMIN'
            ? [...ALL_ADMIN_PERMISSIONS]
            : (body.permissions || DEFAULT_ADMIN_PERMISSIONS).filter((p) =>
                ALL_ADMIN_PERMISSIONS.includes(p)
              );

        const cognitoSync = await syncCognitoCreateUser({
          enabled: cognitoProvisioningEnabled,
          region: jwtVerifier.region,
          userPoolId: jwtVerifier.userPoolId,
          email,
          name,
          role,
          memberId,
          temporaryPassword: tempPassword,
          suppressEmail: true,
        });

        const userId = cognitoSync.cognitoSub || randomUUID();
        const now = new Date().toISOString();
        const adminRecord: LocalUserRecord = {
          userId,
          ...(cognitoSync.cognitoSub ? { cognitoSub: cognitoSync.cognitoSub } : {}),
          email,
          name,
          avatarInitials: getInitials(name),
          role,
          status: normalizeStatus(body.status) || 'ACTIVE',
          memberId,
          permissions,
          passwordHash: hashPassword(tempPassword),
          mustChangePassword: true,
          createdAt: now,
          updatedAt: now,
          createdBy: auth.user.userId,
        };

        db.getSnapshot().users.push(adminRecord);
        db.save();

        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Provisioned ${role} account (${memberId})`,
          target: email,
          category: 'admin',
          metadata: { permissions, cognitoSynced: cognitoSync.synced },
        });
        logger.info('ADMIN_PROVISIONED', `Provisioned ${role} ${memberId}`, {
          actorId: auth.user.userId,
          actorRole: auth.user.role,
          method,
          path: pathname,
          statusCode: 201,
          ip,
        });

        sendJson(req, res, 201, {
          admin: sanitizeUser(adminRecord),
          message:
            'Administrator account provisioned. Share temporary setup instructions securely; permanent password must be set on first login.',
          setupInstructions: {
            loginIdentifier: email,
            memberId,
            mustChangePassword: true,
            cognitoSynced: cognitoSync.synced,
          },
        });
        return;
      }

      if ((method === 'PATCH' || method === 'PUT') && targetUserId) {
        const existing = db.findUserById(targetUserId);
        if (!existing || (existing.role !== 'ADMIN' && existing.role !== 'SUPER_ADMIN')) {
          sendError(req, res, 404, 'NOT_FOUND', 'Administrator account not found.');
          return;
        }

        const body = await parseJsonRequestBody<{
          name?: string;
          adminId?: string;
          memberId?: string;
          role?: 'ADMIN' | 'SUPER_ADMIN';
          permissions?: AdminPermission[];
          status?: string;
        }>(req);

        if (!body) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Invalid JSON body.');
          return;
        }

        const nextStatus = body.status !== undefined ? normalizeStatus(body.status) : undefined;
        if (body.status !== undefined && !nextStatus) {
          sendError(req, res, 400, 'BAD_REQUEST', 'status must be ACTIVE or INACTIVE.');
          return;
        }

        const nextRole = body.role;
        if (nextRole !== undefined && nextRole !== 'ADMIN' && nextRole !== 'SUPER_ADMIN') {
          sendError(req, res, 400, 'BAD_REQUEST', 'role must be ADMIN or SUPER_ADMIN.');
          return;
        }

        const isDemotingSuperAdmin =
          existing.role === 'SUPER_ADMIN' && nextRole !== undefined && nextRole !== 'SUPER_ADMIN';
        const isDeactivatingSuperAdmin =
          existing.role === 'SUPER_ADMIN' &&
          existing.status === 'ACTIVE' &&
          nextStatus === 'INACTIVE';

        if (isDemotingSuperAdmin || isDeactivatingSuperAdmin) {
          if (db.countActiveSuperAdmins() <= 1) {
            logger.security(
              'LAST_SUPER_ADMIN_BLOCKED',
              'Blocked attempt to deactivate or demote last active SUPER_ADMIN.',
              {
                actorId: auth.user.userId,
                actorRole: auth.user.role,
                method,
                path: pathname,
                statusCode: 409,
                ip,
              }
            );
            sendError(
              req,
              res,
              409,
              'LAST_SUPER_ADMIN_PROTECTED',
              'Last-Super-Admin Protection: Cannot deactivate or demote the only active SUPER_ADMIN.'
            );
            return;
          }
        }

        const prevRole = existing.role;
        const prevStatus = existing.status;
        const cognitoAttrs: Array<{ Name: string; Value: string }> = [];

        if (body.name !== undefined && body.name.trim()) {
          existing.name = body.name.trim();
          existing.avatarInitials = getInitials(existing.name);
          cognitoAttrs.push({ Name: 'name', Value: existing.name });
        }
        const memberIdUpdate = (body.memberId || body.adminId || '').trim();
        if (memberIdUpdate) {
          existing.memberId = memberIdUpdate;
          cognitoAttrs.push({ Name: 'custom:memberId', Value: memberIdUpdate });
        }
        if (nextRole && nextRole !== existing.role) {
          existing.role = nextRole;
          cognitoAttrs.push({ Name: 'custom:role', Value: nextRole });
        }
        if (body.permissions !== undefined || existing.role === 'SUPER_ADMIN') {
          existing.permissions =
            existing.role === 'SUPER_ADMIN'
              ? [...ALL_ADMIN_PERMISSIONS]
              : (body.permissions || existing.permissions || DEFAULT_ADMIN_PERMISSIONS).filter(
                  (p) => ALL_ADMIN_PERMISSIONS.includes(p)
                );
        }
        if (nextStatus && nextStatus !== existing.status) {
          existing.status = nextStatus;
        }

        await syncCognitoUpdateUser({
          enabled: cognitoProvisioningEnabled,
          region: jwtVerifier.region,
          userPoolId: jwtVerifier.userPoolId,
          email: existing.email,
          previousRole: prevRole,
          nextRole,
          previousStatus: prevStatus,
          nextStatus,
          attributes: cognitoAttrs,
        });

        existing.updatedAt = new Date().toISOString();
        db.save();

        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action:
            nextStatus && nextStatus !== prevStatus
              ? `Set admin status to ${nextStatus}`
              : `Updated administrator account (${existing.role})`,
          target: existing.email,
          category: 'admin',
        });

        sendJson(req, res, 200, { admin: sanitizeUser(existing) });
        return;
      }
    }

    // -----------------------------------------------------------------------
    // 7. Audit Logs (/admin/audit-logs)
    // -----------------------------------------------------------------------
    if (method === 'GET' && pathname === '/admin/audit-logs') {
      if (!requirePermissionGuard(req, res, auth.user, 'view_audit_logs')) return;
      const limit = Math.min(
        200,
        Math.max(1, Number(parsedUrl.searchParams.get('limit')) || 50)
      );
      const logs = db.getSnapshot().auditLogs.slice(0, limit);
      sendJson(req, res, 200, { logs, auditLogs: logs, count: logs.length });
      return;
    }

    // -----------------------------------------------------------------------
    // 8. Dashboards (/dashboard/admin, /dashboard/student)
    // -----------------------------------------------------------------------
    if (method === 'GET' && pathname === '/dashboard/admin') {
      if (!requireRoleGuard(req, res, auth.user, ['ADMIN', 'SUPER_ADMIN'])) return;

      const snap = db.getSnapshot();
      const students = snap.users.filter((u) => u.role === 'STUDENT');
      const admins = snap.users.filter((u) => u.role === 'ADMIN' || u.role === 'SUPER_ADMIN');
      const pyqs = [...snap.pyqs].sort((a, b) => b.uploadDate.localeCompare(a.uploadDate));
      const resources = [...snap.resources].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
      const recentLogs = snap.auditLogs.slice(0, 20);

      const counts = {
        totalStudents: students.length,
        activeStudents: students.filter((s) => s.status === 'ACTIVE').length,
        totalAdmins: admins.length,
        activeAdmins: admins.filter((a) => a.status === 'ACTIVE').length,
        totalBranches: snap.branches.length,
        totalSemesters: snap.semesters.length,
        totalSubjects: snap.subjects.length,
        totalPyqs: pyqs.length,
        totalResources: resources.length,
        totalGroups: snap.groups.length,
        totalTutors: snap.tutors.length,
      };

      sendJson(req, res, 200, {
        ...counts,
        counts,
        recentPyqs: pyqs.slice(0, 6),
        recentResources: resources.slice(0, 6),
        recentAuditLogs: recentLogs,
      });
      return;
    }

    if (method === 'GET' && pathname === '/dashboard/student') {
      const snap = db.getSnapshot();
      const studentBranch = (auth.user.branch || '').toLowerCase();
      const studentSem = auth.user.semester;

      const matchesAcademicContext = (branchNameOrId?: string, sem?: number): boolean => {
        if (!studentBranch && !studentSem) return true;
        const branchMatch =
          !studentBranch ||
          !branchNameOrId ||
          branchNameOrId.toLowerCase() === studentBranch;
        const semMatch = !studentSem || !sem || sem === studentSem;
        return branchMatch && semMatch;
      };

      const subjects = snap.subjects.filter((s) =>
        matchesAcademicContext(s.branchCode || s.branchName, s.semesterNumber)
      );
      const pyqs = snap.pyqs
        .filter((p) => matchesAcademicContext(p.branch, p.semester))
        .sort((a, b) => b.uploadDate.localeCompare(a.uploadDate));
      const resources = snap.resources
        .filter((r) => matchesAcademicContext(r.branch, r.semester))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const groups = snap.groups.filter(
        (g) =>
          g.memberIds.includes(auth.user.userId) ||
          matchesAcademicContext(g.branch, g.semester)
      );

      sendJson(req, res, 200, {
        branch: auth.user.branch || 'CSE',
        semester: auth.user.semester || 1,
        academicYear: auth.user.academicYear || '2025-26',
        pyqCount: pyqs.length,
        resourceCount: resources.length,
        subjectCount: subjects.length,
        groupCount: groups.length,
        tutorCount: snap.tutors.length,
        student: {
          userId: auth.user.userId,
          name: auth.user.name,
          memberId: auth.user.memberId,
          branch: auth.user.branch,
          semester: auth.user.semester,
          academicYear: auth.user.academicYear,
        },
        counts: {
          subjectsCount: subjects.length,
          pyqsCount: pyqs.length,
          resourcesCount: resources.length,
          groupsCount: groups.length,
          activeBranchesCount: snap.branches.filter((b) => b.isActive).length,
        },
        subjects,
        recentPyqs: pyqs.slice(0, 8),
        recentResources: resources.slice(0, 8),
        groups: groups.slice(0, 8),
      });
      return;
    }

    // -----------------------------------------------------------------------
    // 9. Academics: Branches, Semesters, Subjects
    // -----------------------------------------------------------------------
    if (pathname === '/academics/branches' || pathname.startsWith('/academics/branches/')) {
      const entityId =
        pathname.length > '/academics/branches/'.length
          ? decodeURIComponent(pathname.slice('/academics/branches/'.length))
          : undefined;
      const snap = db.getSnapshot();

      if (method === 'GET' && !entityId) {
        const branches = [...snap.branches].sort((a, b) => a.code.localeCompare(b.code));
        sendJson(req, res, 200, { branches });
        return;
      }

      if (!requirePermissionGuard(req, res, auth.user, 'manage_academics')) return;

      if (method === 'POST' && !entityId) {
        const body = await parseJsonRequestBody<{
          code?: string;
          name?: string;
          departmentHead?: string;
          isActive?: boolean;
        }>(req);
        if (!body?.code?.trim() || !body?.name?.trim()) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Branch code and name are required.');
          return;
        }
        const now = new Date().toISOString();
        const id = randomUUID();
        const code = body.code.trim().toUpperCase();
        const record: BranchRecord = {
          entityType: 'BRANCH',
          entityId: id,
          id,
          code,
          branchCode: code,
          name: body.name.trim(),
          departmentHead: body.departmentHead?.trim(),
          isActive: body.isActive ?? true,
          createdAt: now,
          updatedAt: now,
        };
        snap.branches.push(record);
        db.save();
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Created branch ${code}`,
          target: record.name,
          category: 'academic',
        });
        sendJson(req, res, 201, { branch: record });
        return;
      }

      if ((method === 'PATCH' || method === 'PUT') && entityId) {
        const existing = snap.branches.find((b) => b.id === entityId || b.entityId === entityId);
        if (!existing) {
          sendError(req, res, 404, 'NOT_FOUND', 'Branch not found.');
          return;
        }
        const body = await parseJsonRequestBody<Partial<BranchRecord>>(req);
        if (!body) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Invalid JSON body.');
          return;
        }
        if (body.code) {
          existing.code = body.code.trim().toUpperCase();
          existing.branchCode = existing.code;
        }
        if (body.name) existing.name = body.name.trim();
        if (body.departmentHead !== undefined) {
          existing.departmentHead = body.departmentHead?.trim();
        }
        if (body.isActive !== undefined) existing.isActive = Boolean(body.isActive);
        existing.updatedAt = new Date().toISOString();
        db.save();
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Updated branch ${existing.code}`,
          target: existing.name,
          category: 'academic',
        });
        sendJson(req, res, 200, { branch: existing });
        return;
      }

      if (method === 'DELETE' && entityId) {
        const idx = snap.branches.findIndex((b) => b.id === entityId || b.entityId === entityId);
        if (idx === -1) {
          sendError(req, res, 404, 'NOT_FOUND', 'Branch not found.');
          return;
        }
        const [removed] = snap.branches.splice(idx, 1);
        db.save();
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Deleted branch ${removed.code}`,
          target: removed.name,
          category: 'academic',
        });
        sendJson(req, res, 200, { ok: true, id: entityId });
        return;
      }
    }

    if (pathname === '/academics/semesters' || pathname.startsWith('/academics/semesters/')) {
      const entityId =
        pathname.length > '/academics/semesters/'.length
          ? decodeURIComponent(pathname.slice('/academics/semesters/'.length))
          : undefined;
      const snap = db.getSnapshot();

      if (method === 'GET' && !entityId) {
        const semesters = [...snap.semesters].sort((a, b) => a.number - b.number);
        sendJson(req, res, 200, { semesters });
        return;
      }

      if (!requirePermissionGuard(req, res, auth.user, 'manage_academics')) return;

      if (method === 'POST' && !entityId) {
        const body = await parseJsonRequestBody<{
          number?: number;
          label?: string;
          academicYear?: string;
          isAvailable?: boolean;
        }>(req);
        if (!body || !Number.isFinite(Number(body.number)) || !body.label?.trim()) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Semester number and label are required.');
          return;
        }
        const now = new Date().toISOString();
        const id = randomUUID();
        const record: SemesterRecord = {
          entityType: 'SEMESTER',
          entityId: id,
          id,
          number: Number(body.number),
          label: body.label.trim(),
          academicYear: body.academicYear?.trim() || '2025-26',
          isAvailable: body.isAvailable ?? true,
          createdAt: now,
          updatedAt: now,
        };
        snap.semesters.push(record);
        db.save();
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Created semester ${record.label}`,
          target: record.academicYear,
          category: 'academic',
        });
        sendJson(req, res, 201, { semester: record });
        return;
      }

      if ((method === 'PATCH' || method === 'PUT') && entityId) {
        const existing = snap.semesters.find(
          (s) => s.id === entityId || s.entityId === entityId
        );
        if (!existing) {
          sendError(req, res, 404, 'NOT_FOUND', 'Semester not found.');
          return;
        }
        const body = await parseJsonRequestBody<Partial<SemesterRecord>>(req);
        if (!body) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Invalid JSON body.');
          return;
        }
        if (body.number !== undefined) existing.number = Number(body.number);
        if (body.label) existing.label = body.label.trim();
        if (body.academicYear) existing.academicYear = body.academicYear.trim();
        if (body.isAvailable !== undefined) existing.isAvailable = Boolean(body.isAvailable);
        existing.updatedAt = new Date().toISOString();
        db.save();
        sendJson(req, res, 200, { semester: existing });
        return;
      }

      if (method === 'DELETE' && entityId) {
        const idx = snap.semesters.findIndex(
          (s) => s.id === entityId || s.entityId === entityId
        );
        if (idx === -1) {
          sendError(req, res, 404, 'NOT_FOUND', 'Semester not found.');
          return;
        }
        snap.semesters.splice(idx, 1);
        db.save();
        sendJson(req, res, 200, { ok: true, id: entityId });
        return;
      }
    }

    if (pathname === '/academics/subjects' || pathname.startsWith('/academics/subjects/')) {
      const entityId =
        pathname.length > '/academics/subjects/'.length
          ? decodeURIComponent(pathname.slice('/academics/subjects/'.length))
          : undefined;
      const snap = db.getSnapshot();

      if (method === 'GET' && !entityId) {
        let subjects = [...snap.subjects];
        const branchId = parsedUrl.searchParams.get('branchId');
        const semesterNumber = parsedUrl.searchParams.get('semesterNumber');
        if (branchId) {
          subjects = subjects.filter((s) => s.branchId === branchId);
        }
        if (semesterNumber) {
          subjects = subjects.filter((s) => s.semesterNumber === Number(semesterNumber));
        }
        subjects.sort((a, b) => a.code.localeCompare(b.code));
        sendJson(req, res, 200, { subjects });
        return;
      }

      if (!requirePermissionGuard(req, res, auth.user, 'manage_academics')) return;

      if (method === 'POST' && !entityId) {
        const body = await parseJsonRequestBody<{
          code?: string;
          name?: string;
          branchId?: string;
          branchName?: string;
          semesterNumber?: number;
          credits?: number;
          description?: string;
        }>(req);
        if (
          !body?.code?.trim() ||
          !body?.name?.trim() ||
          !body?.branchId?.trim() ||
          !Number.isFinite(Number(body.semesterNumber))
        ) {
          sendError(
            req,
            res,
            400,
            'BAD_REQUEST',
            'Subject code, name, branchId, and semesterNumber are required.'
          );
          return;
        }
        const branch = snap.branches.find((b) => b.id === body.branchId);
        const now = new Date().toISOString();
        const id = randomUUID();
        const record: SubjectRecord = {
          entityType: 'SUBJECT',
          entityId: id,
          id,
          code: body.code.trim().toUpperCase(),
          branchCode: branch?.code || body.branchName?.trim() || body.branchId.trim(),
          name: body.name.trim(),
          branchId: body.branchId.trim(),
          branchName: body.branchName?.trim() || branch?.code || body.branchId.trim(),
          semesterNumber: Number(body.semesterNumber),
          credits: Number(body.credits) || 4,
          description: body.description?.trim(),
          createdAt: now,
          updatedAt: now,
        };
        snap.subjects.push(record);
        db.save();
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Created subject ${record.code}`,
          target: record.name,
          category: 'academic',
        });
        sendJson(req, res, 201, { subject: record });
        return;
      }

      if ((method === 'PATCH' || method === 'PUT') && entityId) {
        const existing = snap.subjects.find(
          (s) => s.id === entityId || s.entityId === entityId
        );
        if (!existing) {
          sendError(req, res, 404, 'NOT_FOUND', 'Subject not found.');
          return;
        }
        const body = await parseJsonRequestBody<Partial<SubjectRecord>>(req);
        if (!body) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Invalid JSON body.');
          return;
        }
        if (body.code) existing.code = body.code.trim().toUpperCase();
        if (body.name) existing.name = body.name.trim();
        if (body.branchId) existing.branchId = body.branchId.trim();
        if (body.branchName) existing.branchName = body.branchName.trim();
        if (body.semesterNumber !== undefined) {
          existing.semesterNumber = Number(body.semesterNumber);
        }
        if (body.credits !== undefined) existing.credits = Number(body.credits);
        if (body.description !== undefined) existing.description = body.description;
        existing.updatedAt = new Date().toISOString();
        db.save();
        sendJson(req, res, 200, { subject: existing });
        return;
      }

      if (method === 'DELETE' && entityId) {
        const idx = snap.subjects.findIndex(
          (s) => s.id === entityId || s.entityId === entityId
        );
        if (idx === -1) {
          sendError(req, res, 404, 'NOT_FOUND', 'Subject not found.');
          return;
        }
        snap.subjects.splice(idx, 1);
        db.save();
        sendJson(req, res, 200, { ok: true, id: entityId });
        return;
      }
    }

    // -----------------------------------------------------------------------
    // 10. PYQs (/pyqs)
    // -----------------------------------------------------------------------
    if (method === 'POST' && pathname === '/pyqs/upload-url') {
      if (!requirePermissionGuard(req, res, auth.user, 'manage_pyqs')) return;
      const body = await parseJsonRequestBody<{
        fileName?: string;
        contentType?: string;
        branch?: string;
        semester?: number;
      }>(req);
      if (!body?.fileName) {
        sendError(req, res, 400, 'BAD_REQUEST', 'fileName is required.');
        return;
      }
      const safeFileName = pathSafeBasename(body.fileName);
      const s3Key = `pyqs/${body.branch || 'general'}/sem-${body.semester || 1}/${randomUUID()}-${safeFileName}`;
      const uploadUrl = `${getServerBaseUrl(req)}/local-upload/${encodeURIComponent(s3Key)}`;
      sendJson(req, res, 200, { uploadUrl, s3Key, expiresInSeconds: 300 });
      return;
    }

    if (pathname === '/pyqs' || pathname.startsWith('/pyqs/')) {
      const snap = db.getSnapshot();
      const rest = pathname.length > '/pyqs/'.length ? pathname.slice('/pyqs/'.length) : '';
      const isDownloadUrl = rest.endsWith('/download-url');
      const pyqId = isDownloadUrl
        ? decodeURIComponent(rest.slice(0, -'/download-url'.length))
        : rest
          ? decodeURIComponent(rest)
          : undefined;

      if (method === 'GET' && isDownloadUrl && pyqId) {
        const item = snap.pyqs.find((p) => p.pyqId === pyqId || p.id === pyqId);
        if (!item) {
          sendError(req, res, 404, 'NOT_FOUND', 'PYQ paper not found.');
          return;
        }
        sendJson(req, res, 200, {
          downloadUrl: `${getServerBaseUrl(req)}/local-files/${encodeURIComponent(item.fileName)}`,
          fileName: item.fileName,
          pyqId: item.pyqId,
          expiresInSeconds: 300,
        });
        return;
      }

      if (method === 'GET' && !pyqId) {
        let items = [...snap.pyqs];
        const year = parsedUrl.searchParams.get('year') || parsedUrl.searchParams.get('academicYear');
        const branch = parsedUrl.searchParams.get('branch');
        const semester = parsedUrl.searchParams.get('semester');
        const subject = parsedUrl.searchParams.get('subject');
        const search = parsedUrl.searchParams.get('search');

        if (year) items = items.filter((p) => p.academicYear === year);
        if (branch) {
          const b = branch.toLowerCase();
          items = items.filter(
            (p) => p.branch.toLowerCase() === b || p.branchId.toLowerCase() === b
          );
        }
        if (semester) items = items.filter((p) => p.semester === Number(semester));
        if (subject) {
          const s = subject.toLowerCase();
          items = items.filter(
            (p) =>
              p.subject.toLowerCase().includes(s) ||
              p.subjectCode.toLowerCase().includes(s) ||
              p.subjectId.toLowerCase() === s
          );
        }
        if (search) {
          const q = search.toLowerCase();
          items = items.filter(
            (p) =>
              p.title.toLowerCase().includes(q) ||
              p.subject.toLowerCase().includes(q) ||
              p.subjectCode.toLowerCase().includes(q)
          );
        }
        items.sort((a, b) => b.uploadDate.localeCompare(a.uploadDate));
        sendJson(req, res, 200, { pyqs: items, count: items.length });
        return;
      }

      if (!requirePermissionGuard(req, res, auth.user, 'manage_pyqs')) return;

      if (method === 'POST' && !pyqId) {
        const body = await parseJsonRequestBody<{
          title?: string;
          academicYear?: string;
          branch?: string;
          branchId?: string;
          semester?: number;
          semesterId?: string;
          subject?: string;
          subjectId?: string;
          subjectCode?: string;
          examType?: ExamType;
          s3Key?: string;
          fileName?: string;
          fileSizeBytes?: number;
          fileSizeLabel?: string;
        }>(req);

        if (
          !body?.title?.trim() ||
          !body?.branch?.trim() ||
          !body?.subject?.trim() ||
          !Number.isFinite(Number(body.semester))
        ) {
          sendError(
            req,
            res,
            400,
            'BAD_REQUEST',
            'title, branch, semester, and subject are required.'
          );
          return;
        }

        const id = randomUUID();
        const now = new Date().toISOString();
        const semester = Number(body.semester);
        const branchId = body.branchId || `br-${body.branch.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        const semesterId = body.semesterId || `sem-${semester}`;
        const fileName = body.fileName || `${body.subjectCode || 'PYQ'}-${id.slice(0, 6)}.pdf`;
        const record: PYQRecord = {
          pyqId: id,
          id,
          title: body.title.trim(),
          academicYear: body.academicYear?.trim() || String(new Date().getFullYear()),
          branchId,
          branch: body.branch.trim(),
          semesterId,
          semester,
          branchSem: `${branchId}#${semesterId}`,
          subjectId: body.subjectId || `sub-${(body.subjectCode || 'gen').toLowerCase()}`,
          subject: body.subject.trim(),
          subjectCode: body.subjectCode?.trim() || 'GEN',
          examType: body.examType || 'End-Semester',
          s3Key: body.s3Key || `pyqs/${body.branch.trim()}/sem-${semester}/${fileName}`,
          fileName,
          fileSizeBytes: body.fileSizeBytes,
          fileSizeLabel: body.fileSizeLabel || formatBytesLabel(body.fileSizeBytes),
          uploadDate: now.slice(0, 10),
          uploadedBy: auth.user.name,
          uploadedById: auth.user.userId,
          createdAt: now,
          updatedAt: now,
        };
        snap.pyqs.push(record);
        db.save();
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Uploaded PYQ (${record.subjectCode})`,
          target: record.title,
          category: 'pyq',
        });
        sendJson(req, res, 201, { pyq: record });
        return;
      }

      if ((method === 'PATCH' || method === 'PUT') && pyqId) {
        const existing = snap.pyqs.find((p) => p.pyqId === pyqId || p.id === pyqId);
        if (!existing) {
          sendError(req, res, 404, 'NOT_FOUND', 'PYQ paper not found.');
          return;
        }
        const body = await parseJsonRequestBody<Partial<PYQRecord>>(req);
        if (!body) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Invalid JSON body.');
          return;
        }
        if (body.title) existing.title = body.title.trim();
        if (body.academicYear) existing.academicYear = body.academicYear.trim();
        if (body.branch) existing.branch = body.branch.trim();
        if (body.semester !== undefined) existing.semester = Number(body.semester);
        if (body.subject) existing.subject = body.subject.trim();
        if (body.subjectCode) existing.subjectCode = body.subjectCode.trim();
        if (body.examType) existing.examType = body.examType;
        existing.updatedAt = new Date().toISOString();
        db.save();
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Updated PYQ (${existing.subjectCode})`,
          target: existing.title,
          category: 'pyq',
        });
        sendJson(req, res, 200, { pyq: existing });
        return;
      }

      if (method === 'DELETE' && pyqId) {
        const idx = snap.pyqs.findIndex((p) => p.pyqId === pyqId || p.id === pyqId);
        if (idx === -1) {
          sendError(req, res, 404, 'NOT_FOUND', 'PYQ paper not found.');
          return;
        }
        const [removed] = snap.pyqs.splice(idx, 1);
        db.save();
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Deleted PYQ (${removed.subjectCode})`,
          target: removed.title,
          category: 'pyq',
        });
        sendJson(req, res, 200, { ok: true, id: pyqId });
        return;
      }
    }

    // -----------------------------------------------------------------------
    // 11. Study Resources (/resources)
    // -----------------------------------------------------------------------
    if (method === 'POST' && pathname === '/resources/upload-url') {
      if (!requirePermissionGuard(req, res, auth.user, 'manage_resources')) return;
      const body = await parseJsonRequestBody<{
        fileName?: string;
        contentType?: string;
        branch?: string;
        semester?: number;
      }>(req);
      if (!body?.fileName) {
        sendError(req, res, 400, 'BAD_REQUEST', 'fileName is required.');
        return;
      }
      const safeFileName = pathSafeBasename(body.fileName);
      const s3Key = `resources/${body.branch || 'general'}/sem-${body.semester || 1}/${randomUUID()}-${safeFileName}`;
      const uploadUrl = `${getServerBaseUrl(req)}/local-upload/${encodeURIComponent(s3Key)}`;
      sendJson(req, res, 200, { uploadUrl, s3Key, expiresInSeconds: 300 });
      return;
    }

    if (pathname === '/resources' || pathname.startsWith('/resources/')) {
      const snap = db.getSnapshot();
      const rest =
        pathname.length > '/resources/'.length ? pathname.slice('/resources/'.length) : '';
      const isDownloadUrl = rest.endsWith('/download-url');
      const resourceId = isDownloadUrl
        ? decodeURIComponent(rest.slice(0, -'/download-url'.length))
        : rest
          ? decodeURIComponent(rest)
          : undefined;

      if (method === 'GET' && isDownloadUrl && resourceId) {
        const item = snap.resources.find(
          (r) => r.resourceId === resourceId || r.id === resourceId
        );
        if (!item) {
          sendError(req, res, 404, 'NOT_FOUND', 'Study resource not found.');
          return;
        }
        sendJson(req, res, 200, {
          downloadUrl: `${getServerBaseUrl(req)}/local-files/${encodeURIComponent(item.fileName)}`,
          fileName: item.fileName,
          resourceId: item.resourceId,
          expiresInSeconds: 300,
        });
        return;
      }

      if (method === 'GET' && !resourceId) {
        let items = [...snap.resources];
        const branch = parsedUrl.searchParams.get('branch');
        const semester = parsedUrl.searchParams.get('semester');
        const subject = parsedUrl.searchParams.get('subject');
        const resourceType = parsedUrl.searchParams.get('resourceType');
        const search = parsedUrl.searchParams.get('search');

        if (branch) {
          const b = branch.toLowerCase();
          items = items.filter(
            (r) => r.branch.toLowerCase() === b || r.branchId.toLowerCase() === b
          );
        }
        if (semester) items = items.filter((r) => r.semester === Number(semester));
        if (subject) {
          const s = subject.toLowerCase();
          items = items.filter(
            (r) =>
              r.subject.toLowerCase().includes(s) || r.subjectCode.toLowerCase().includes(s)
          );
        }
        if (resourceType) items = items.filter((r) => r.resourceType === resourceType);
        if (search) {
          const q = search.toLowerCase();
          items = items.filter(
            (r) =>
              r.title.toLowerCase().includes(q) ||
              r.description.toLowerCase().includes(q) ||
              r.subject.toLowerCase().includes(q) ||
              r.subjectCode.toLowerCase().includes(q)
          );
        }
        items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        sendJson(req, res, 200, { resources: items, count: items.length });
        return;
      }

      if (!requirePermissionGuard(req, res, auth.user, 'manage_resources')) return;

      if (method === 'POST' && !resourceId) {
        const body = await parseJsonRequestBody<{
          title?: string;
          description?: string;
          resourceType?: ResourceType;
          branch?: string;
          branchId?: string;
          semester?: number;
          subject?: string;
          subjectId?: string;
          subjectCode?: string;
          s3Key?: string;
          fileName?: string;
          fileSizeBytes?: number;
          fileSizeLabel?: string;
        }>(req);

        if (
          !body?.title?.trim() ||
          !body?.branch?.trim() ||
          !body?.subject?.trim() ||
          !Number.isFinite(Number(body.semester))
        ) {
          sendError(
            req,
            res,
            400,
            'BAD_REQUEST',
            'title, branch, semester, and subject are required.'
          );
          return;
        }

        const id = randomUUID();
        const now = new Date().toISOString();
        const semester = Number(body.semester);
        const branchId = body.branchId || `br-${body.branch.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
        const fileName =
          body.fileName || `${body.subjectCode || 'RES'}-${id.slice(0, 6)}.pdf`;
        const record: StudyResourceRecord = {
          resourceId: id,
          id,
          title: body.title.trim(),
          description: body.description?.trim() || '',
          resourceType: body.resourceType || 'Notes',
          branchId,
          branch: body.branch.trim(),
          semester,
          subjectId: body.subjectId || `sub-${(body.subjectCode || 'gen').toLowerCase()}`,
          subject: body.subject.trim(),
          subjectCode: body.subjectCode?.trim() || 'GEN',
          s3Key: body.s3Key || `resources/${body.branch.trim()}/sem-${semester}/${fileName}`,
          fileName,
          fileSizeBytes: body.fileSizeBytes,
          fileSizeLabel: body.fileSizeLabel || formatBytesLabel(body.fileSizeBytes),
          uploadDate: now.slice(0, 10),
          uploadedBy: auth.user.name,
          uploadedById: auth.user.userId,
          createdAt: now,
          updatedAt: now,
        };
        snap.resources.push(record);
        db.save();
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Published study resource (${record.subjectCode})`,
          target: record.title,
          category: 'resource',
        });
        sendJson(req, res, 201, { resource: record });
        return;
      }

      if ((method === 'PATCH' || method === 'PUT') && resourceId) {
        const existing = snap.resources.find(
          (r) => r.resourceId === resourceId || r.id === resourceId
        );
        if (!existing) {
          sendError(req, res, 404, 'NOT_FOUND', 'Study resource not found.');
          return;
        }
        const body = await parseJsonRequestBody<Partial<StudyResourceRecord>>(req);
        if (!body) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Invalid JSON body.');
          return;
        }
        if (body.title) existing.title = body.title.trim();
        if (body.description !== undefined) existing.description = body.description;
        if (body.resourceType) existing.resourceType = body.resourceType;
        if (body.branch) existing.branch = body.branch.trim();
        if (body.semester !== undefined) existing.semester = Number(body.semester);
        if (body.subject) existing.subject = body.subject.trim();
        if (body.subjectCode) existing.subjectCode = body.subjectCode.trim();
        existing.updatedAt = new Date().toISOString();
        db.save();
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Updated study resource (${existing.subjectCode})`,
          target: existing.title,
          category: 'resource',
        });
        sendJson(req, res, 200, { resource: existing });
        return;
      }

      if (method === 'DELETE' && resourceId) {
        const idx = snap.resources.findIndex(
          (r) => r.resourceId === resourceId || r.id === resourceId
        );
        if (idx === -1) {
          sendError(req, res, 404, 'NOT_FOUND', 'Study resource not found.');
          return;
        }
        const [removed] = snap.resources.splice(idx, 1);
        db.save();
        db.appendAuditLog({
          actorId: auth.user.userId,
          actorName: auth.user.name,
          actorRole: auth.user.role,
          action: `Deleted study resource (${removed.subjectCode})`,
          target: removed.title,
          category: 'resource',
        });
        sendJson(req, res, 200, { ok: true, id: resourceId });
        return;
      }
    }

    // -----------------------------------------------------------------------
    // 12. Collaboration: Study Groups & Peer Tutoring
    // -----------------------------------------------------------------------
    if (pathname === '/groups' || pathname.startsWith('/groups/')) {
      const snap = db.getSnapshot();
      const rest = pathname.length > '/groups/'.length ? pathname.slice('/groups/'.length) : '';

      if (method === 'GET' && !rest) {
        let groups = [...snap.groups];
        const subject = parsedUrl.searchParams.get('subject');
        const branch = parsedUrl.searchParams.get('branch');
        const search = parsedUrl.searchParams.get('search');
        if (subject) {
          const s = subject.toLowerCase();
          groups = groups.filter((g) => g.subject.toLowerCase().includes(s));
        }
        if (branch) {
          const b = branch.toLowerCase();
          groups = groups.filter((g) => !g.branch || g.branch.toLowerCase() === b);
        }
        if (search) {
          const q = search.toLowerCase();
          groups = groups.filter(
            (g) =>
              g.name.toLowerCase().includes(q) ||
              g.subject.toLowerCase().includes(q) ||
              g.description.toLowerCase().includes(q)
          );
        }
        groups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        sendJson(req, res, 200, { groups, count: groups.length });
        return;
      }

      if (method === 'POST' && !rest) {
        const body = await parseJsonRequestBody<{
          name?: string;
          subject?: string;
          branch?: string;
          semester?: number;
          description?: string;
          schedule?: string;
          studyMode?: StudyMode;
          locationOrLink?: string;
          maxMembers?: number;
          tags?: string[];
          nextSession?: string;
        }>(req);

        if (!body?.name?.trim() || !body?.subject?.trim()) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Group name and subject are required.');
          return;
        }

        const now = new Date().toISOString();
        const id = randomUUID();
        const group: StudyGroupRecord = {
          itemType: 'GROUP',
          itemId: id,
          id,
          name: body.name.trim(),
          subject: body.subject.trim(),
          branch: body.branch?.trim() || auth.user.branch,
          semester: body.semester !== undefined ? Number(body.semester) : auth.user.semester,
          description: body.description?.trim() || '',
          schedule: body.schedule?.trim() || 'Flexible',
          studyMode: body.studyMode || 'Hybrid',
          locationOrLink: body.locationOrLink?.trim() || 'Campus / Online Link TBD',
          maxMembers: Math.max(2, Math.min(50, Number(body.maxMembers) || 8)),
          memberIds: [auth.user.userId],
          creatorId: auth.user.userId,
          creatorName: auth.user.name,
          tags: Array.isArray(body.tags)
            ? body.tags.map((t) => String(t).trim()).filter(Boolean)
            : [],
          nextSession: body.nextSession?.trim() || 'Upcoming this week',
          createdAt: now,
          updatedAt: now,
        };
        snap.groups.push(group);
        db.save();
        sendJson(req, res, 201, { group });
        return;
      }

      if (method === 'POST' && rest.endsWith('/join')) {
        const groupId = decodeURIComponent(rest.slice(0, -'/join'.length));
        const group = snap.groups.find((g) => g.id === groupId || g.itemId === groupId);
        if (!group) {
          sendError(req, res, 404, 'NOT_FOUND', 'Study group not found.');
          return;
        }
        if (!group.memberIds.includes(auth.user.userId)) {
          if (group.memberIds.length >= group.maxMembers) {
            sendError(req, res, 409, 'GROUP_FULL', 'Study group has reached maximum capacity.');
            return;
          }
          group.memberIds.push(auth.user.userId);
          group.updatedAt = new Date().toISOString();
          db.save();
        }
        sendJson(req, res, 200, { group });
        return;
      }

      if (method === 'POST' && rest.endsWith('/leave')) {
        const groupId = decodeURIComponent(rest.slice(0, -'/leave'.length));
        const group = snap.groups.find((g) => g.id === groupId || g.itemId === groupId);
        if (!group) {
          sendError(req, res, 404, 'NOT_FOUND', 'Study group not found.');
          return;
        }
        group.memberIds = group.memberIds.filter((id) => id !== auth.user.userId);
        group.updatedAt = new Date().toISOString();
        db.save();
        sendJson(req, res, 200, { group });
        return;
      }
    }

    if (pathname === '/tutors') {
      const snap = db.getSnapshot();
      if (method === 'GET') {
        sendJson(req, res, 200, {
          tutors: snap.tutors,
          requests: snap.tutorRequests.filter(
            (r) =>
              r.studentId === auth.user.userId ||
              r.tutorId === auth.user.userId ||
              auth.user.role !== 'STUDENT'
          ),
        });
        return;
      }

      if (method === 'POST') {
        const body = await parseJsonRequestBody<Partial<TutorProfileRecord>>(req);
        if (!body) {
          sendError(req, res, 400, 'BAD_REQUEST', 'Invalid JSON body.');
          return;
        }
        const now = new Date().toISOString();
        let existing = snap.tutors.find((t) => t.studentId === auth.user.userId);
        if (existing) {
          if (Array.isArray(body.subjects)) existing.subjects = body.subjects;
          if (Array.isArray(body.expertise)) existing.expertise = body.expertise;
          if (Array.isArray(body.availability)) existing.availability = body.availability;
          if (body.hourlyNote !== undefined) existing.hourlyNote = body.hourlyNote;
          if (body.isAvailable !== undefined) existing.isAvailable = Boolean(body.isAvailable);
          existing.updatedAt = now;
        } else {
          const id = randomUUID();
          existing = {
            itemType: 'TUTOR',
            itemId: id,
            id,
            studentId: auth.user.userId,
            studentName: auth.user.name,
            branch: auth.user.branch || 'CSE',
            semester: auth.user.semester || 1,
            subjects: Array.isArray(body.subjects) ? body.subjects : auth.user.subjects || [],
            expertise: Array.isArray(body.expertise) ? body.expertise : [],
            availability: Array.isArray(body.availability)
              ? body.availability
              : auth.user.availabilitySlots || [],
            rating: 5.0,
            sessionsCompleted: 0,
            hourlyNote: body.hourlyNote || 'Available for peer tutoring.',
            isAvailable: body.isAvailable ?? true,
            createdAt: now,
            updatedAt: now,
          };
          snap.tutors.push(existing);
        }
        db.save();
        sendJson(req, res, 200, { tutor: existing });
        return;
      }
    }

    if (pathname === '/tutors/requests' || pathname.startsWith('/tutors/requests/')) {
      const snap = db.getSnapshot();
      const requestId =
        pathname.length > '/tutors/requests/'.length
          ? decodeURIComponent(pathname.slice('/tutors/requests/'.length))
          : undefined;

      if (method === 'GET' && !requestId) {
        const requests = snap.tutorRequests.filter(
          (r) =>
            r.studentId === auth.user.userId ||
            r.tutorId === auth.user.userId ||
            auth.user.role !== 'STUDENT'
        );
        sendJson(req, res, 200, { requests });
        return;
      }

      if (method === 'POST' && !requestId) {
        const body = await parseJsonRequestBody<{
          tutorId?: string;
          subject?: string;
          topic?: string;
          preferredTime?: string;
          note?: string;
        }>(req);
        if (!body?.tutorId || !body?.subject || !body?.topic) {
          sendError(
            req,
            res,
            400,
            'BAD_REQUEST',
            'tutorId, subject, and topic are required.'
          );
          return;
        }
        const now = new Date().toISOString();
        const id = randomUUID();
        const record: TutoringRequestRecord = {
          itemType: 'TUTOR_REQUEST',
          itemId: id,
          id,
          tutorId: body.tutorId,
          studentId: auth.user.userId,
          studentName: auth.user.name,
          subject: body.subject.trim(),
          topic: body.topic.trim(),
          preferredTime: body.preferredTime?.trim() || 'Flexible',
          status: 'Pending',
          note: body.note?.trim(),
          createdAt: now,
          updatedAt: now,
        };
        snap.tutorRequests.push(record);
        db.save();
        sendJson(req, res, 201, { request: record });
        return;
      }

      if ((method === 'PATCH' || method === 'PUT') && requestId) {
        const existing = snap.tutorRequests.find(
          (r) => r.id === requestId || r.itemId === requestId
        );
        if (!existing) {
          sendError(req, res, 404, 'NOT_FOUND', 'Tutoring request not found.');
          return;
        }
        const tutorProfile = snap.tutors.find((t) => t.id === existing.tutorId);
        const isTutorOwner =
          existing.tutorId === auth.user.userId || tutorProfile?.studentId === auth.user.userId;
        if (!isTutorOwner && auth.user.role === 'STUDENT') {
          sendError(
            req,
            res,
            403,
            'FORBIDDEN',
            'Only the assigned tutor or an administrator can respond to this request.'
          );
          return;
        }
        const body = await parseJsonRequestBody<{ status?: 'Accepted' | 'Declined' }>(req);
        if (!body?.status || (body.status !== 'Accepted' && body.status !== 'Declined')) {
          sendError(req, res, 400, 'BAD_REQUEST', 'status must be Accepted or Declined.');
          return;
        }
        existing.status = body.status;
        existing.updatedAt = new Date().toISOString();
        db.save();
        sendJson(req, res, 200, { request: existing });
        return;
      }
    }

    sendError(req, res, 404, 'NOT_FOUND', `Route ${method} ${pathname} not found.`);
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      logger.error('UNHANDLED_SERVER_ERROR', err instanceof Error ? err.message : String(err), {
        method: req.method,
        path: req.url,
        statusCode: 500,
        ip: getClientIp(req),
      });
      if (!res.headersSent) {
        sendError(req, res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      }
    });
  });

  const host = options.host || '127.0.0.1';
  const port = options.port ?? Number(process.env.PORT || 4000);

  return {
    server,
    db,
    logger,
    jwtVerifier,
    start: () =>
      new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.removeListener('error', reject);
          const addr = server.address();
          const actualPort = typeof addr === 'object' && addr ? addr.port : port;
          const url = `http://${host === '0.0.0.0' ? 'localhost' : host}:${actualPort}`;
          logger.info('SERVER_STARTED', `EduDrishti local API listening at ${url}`, {
            meta: {
              port: actualPort,
              dbPath: db.dbPath,
              cognitoPoolId: jwtVerifier.userPoolId,
              cognitoProvisioningEnabled,
            },
          });
          resolve({ port: actualPort, url });
        });
      }),
    close: () =>
      new Promise((resolve, reject) => {
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}

function pathSafeBasename(input: string): string {
  const base = input.split(/[\\/]/).pop() || 'document.pdf';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_');
}

if (require.main === module) {
  loadLocalEnvFile();
  const instance = createLocalServer({
    host: process.env.HOST || 'localhost',
    port: Number(process.env.PORT || 4000),
  });
  instance.start().catch((err) => {
    console.error('Failed to start EduDrishti local server:', err);
    process.exit(1);
  });

  const shutdown = () => {
    instance.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
