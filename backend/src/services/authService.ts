import { query, withTransaction } from '../db/pool';
import {
  JwtAuthError,
  invalidateAuthUserCache,
  markTokenRevokedInCache,
  revokeToken,
  signChallengeToken,
  signLocalToken,
  tryExtractRevocationInfo,
  verifyChallengeToken,
  type AuthenticatedUser,
  type RequestAuthContext,
} from '../middleware/auth';
import {
  AppError,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../utils/errors';
import { RESTRICTED_PROFILE_FIELDS } from '../validators/auth';
import {
  AUTH_USER_COLUMNS,
  PUBLIC_USER_COLUMNS,
  hashPassword,
  isRoleAuthorizedForPortal,
  isStrongPassword,
  mapDbUserToPublic,
  verifyPassword,
  writeAuditLog,
  type DbUserRow,
  type PortalType,
} from './common';

export type LocalLoginResult =
  | {
      status: 'AUTHENTICATED';
      token: string;
      expiresAt: number;
      user: AuthenticatedUser;
    }
  | {
      status: 'NEW_PASSWORD_REQUIRED';
      challengeName: 'NEW_PASSWORD_REQUIRED';
      challengeToken: string;
      username: string;
      portal?: PortalType;
    };

export async function localLogin(params: {
  identifier: string;
  password: string;
  portal?: PortalType;
}): Promise<LocalLoginResult> {
  const identifier = params.identifier.trim();
  const res = await query<DbUserRow>(
    `SELECT ${AUTH_USER_COLUMNS}
     FROM users
     WHERE LOWER(email) = LOWER($1) OR UPPER(member_id) = UPPER($1)
     LIMIT 1`,
    [identifier]
  );

  const row = res.rows[0];
  if (!row || !verifyPassword(params.password, row.password_hash)) {
    throw new UnauthorizedError(
      'Invalid email/member ID or password.',
      'INVALID_CREDENTIALS'
    );
  }

  if (row.status !== 'ACTIVE') {
    throw new ForbiddenError(
      'Your account has been deactivated by an administrator.',
      'ACCOUNT_DEACTIVATED'
    );
  }

  if (params.portal && !isRoleAuthorizedForPortal(row.role, params.portal)) {
    throw new ForbiddenError(
      `Your account role (${row.role}) is not authorized for the ${params.portal} portal.`,
      'PORTAL_UNAUTHORIZED',
      { requiredPortal: params.portal, actualRole: row.role }
    );
  }

  const publicUser = mapDbUserToPublic(row);

  if (row.must_change_password) {
    const challenge = signChallengeToken(
      { id: publicUser.id, email: publicUser.email },
      params.portal
    );
    return {
      status: 'NEW_PASSWORD_REQUIRED',
      challengeName: 'NEW_PASSWORD_REQUIRED',
      challengeToken: challenge.token,
      username: publicUser.email,
      ...(params.portal ? { portal: params.portal } : {}),
    };
  }

  const updatedRes = await query<DbUserRow>(
    `UPDATE users
     SET last_login_at = NOW()
     WHERE id = $1
     RETURNING ${PUBLIC_USER_COLUMNS}`,
    [row.id]
  );

  const freshUser = updatedRes.rows[0]
    ? mapDbUserToPublic(updatedRes.rows[0])
    : publicUser;
  const signed = signLocalToken({
    id: freshUser.id,
    email: freshUser.email,
    memberId: freshUser.memberId,
    role: freshUser.role,
  });

  await writeAuditLog({
    actorId: freshUser.id,
    actorName: freshUser.name,
    actorRole: freshUser.role,
    action: `Signed in via local portal${params.portal ? ` (${params.portal})` : ''}`,
    target: freshUser.email,
    category: 'auth',
  });

  return {
    status: 'AUTHENTICATED',
    token: signed.token,
    expiresAt: signed.expiresAtMs,
    user: freshUser,
  };
}

export async function completeNewPassword(params: {
  challengeToken: string;
  newPassword: string;
  portal?: PortalType;
}): Promise<{
  status: 'AUTHENTICATED';
  token: string;
  expiresAt: number;
  user: AuthenticatedUser;
}> {
  let verified;
  try {
    verified = await verifyChallengeToken(params.challengeToken);
  } catch (err) {
    if (err instanceof JwtAuthError) {
      throw new AppError(err.message, err.statusCode, err.code);
    }
    throw new UnauthorizedError('Invalid password challenge token.', 'INVALID_CHALLENGE');
  }

  if (!isStrongPassword(params.newPassword)) {
    throw new BadRequestError(
      'Password must be at least 8 characters and include uppercase, lowercase, and a number.',
      'WEAK_PASSWORD'
    );
  }

  const sub =
    typeof verified.claims.sub === 'string' ? verified.claims.sub.trim() : '';
  if (!sub) {
    throw new UnauthorizedError('Invalid challenge token subject.', 'INVALID_CHALLENGE');
  }

  const requestedPortal =
    params.portal ||
    (verified.claims.portal as PortalType | undefined);

  const freshUser = await withTransaction(async (client) => {
    const userRes = await client.query<DbUserRow>(
      `SELECT ${PUBLIC_USER_COLUMNS}
       FROM users
       WHERE id = $1
       FOR UPDATE`,
      [sub]
    );
    const existing = userRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Account not found.', 'USER_NOT_FOUND');
    }
    if (existing.status !== 'ACTIVE') {
      throw new ForbiddenError(
        'Your account has been deactivated by an administrator.',
        'ACCOUNT_DEACTIVATED'
      );
    }
    if (
      requestedPortal &&
      !isRoleAuthorizedForPortal(existing.role, requestedPortal)
    ) {
      throw new ForbiddenError(
        `Your account role (${existing.role}) is not authorized for the ${requestedPortal} portal.`,
        'PORTAL_UNAUTHORIZED',
        { requiredPortal: requestedPortal, actualRole: existing.role }
      );
    }

    const nextHash = hashPassword(params.newPassword);
    const updatedRes = await client.query<DbUserRow>(
      `UPDATE users
       SET password_hash = $1,
           must_change_password = FALSE,
           last_login_at = NOW()
       WHERE id = $2
       RETURNING ${PUBLIC_USER_COLUMNS}`,
      [nextHash, existing.id]
    );

    // Revoke single-use challenge token atomically inside transaction
    await client.query(
      `INSERT INTO revoked_tokens (token_key, user_id, expires_at_ms)
       VALUES ($1, $2, $3)
       ON CONFLICT (token_key) DO UPDATE
         SET user_id = COALESCE(EXCLUDED.user_id, revoked_tokens.user_id),
             expires_at_ms = GREATEST(revoked_tokens.expires_at_ms, EXCLUDED.expires_at_ms)`,
      [verified.tokenKey, existing.id, verified.expiresAtMs]
    );

    const mapped = mapDbUserToPublic(updatedRes.rows[0]);
    await writeAuditLog(
      {
        actorId: mapped.id,
        actorName: mapped.name,
        actorRole: mapped.role,
        action: 'Completed first-login password setup',
        target: mapped.email,
        category: 'auth',
      },
      client
    );

    return mapped;
  });

  markTokenRevokedInCache(verified.tokenKey);
  invalidateAuthUserCache(freshUser.id);

  const signed = signLocalToken({
    id: freshUser.id,
    email: freshUser.email,
    memberId: freshUser.memberId,
    role: freshUser.role,
  });

  return {
    status: 'AUTHENTICATED',
    token: signed.token,
    expiresAt: signed.expiresAtMs,
    user: freshUser,
  };
}

export async function changePassword(params: {
  user: AuthenticatedUser;
  oldPassword: string;
  newPassword: string;
}): Promise<{ changed: true; message: string }> {
  const res = await query<{ password_hash: string | null }>(
    'SELECT password_hash FROM users WHERE id = $1 LIMIT 1',
    [params.user.id]
  );
  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('User account not found.', 'USER_NOT_FOUND');
  }
  if (!row.password_hash) {
    throw new BadRequestError(
      'This account uses external Cognito password management.',
      'COGNITO_MANAGED_PASSWORD'
    );
  }
  if (!verifyPassword(params.oldPassword, row.password_hash)) {
    throw new UnauthorizedError(
      'Current password is incorrect.',
      'INVALID_CURRENT_PASSWORD'
    );
  }
  if (params.oldPassword === params.newPassword) {
    throw new BadRequestError(
      'New password must be different from your current password.',
      'SAME_PASSWORD'
    );
  }
  if (!isStrongPassword(params.newPassword)) {
    throw new BadRequestError(
      'Password must be at least 8 characters and include uppercase, lowercase, and a number.',
      'WEAK_PASSWORD'
    );
  }

  const nextHash = hashPassword(params.newPassword);
  await query(
    `UPDATE users
     SET password_hash = $1,
         must_change_password = FALSE
     WHERE id = $2`,
    [nextHash, params.user.id]
  );
  invalidateAuthUserCache(params.user.id);

  await writeAuditLog({
    actorId: params.user.id,
    actorName: params.user.name,
    actorRole: params.user.role,
    action: 'Changed account password',
    target: params.user.email,
    category: 'auth',
  });

  return { changed: true, message: 'Password updated successfully.' };
}

export async function logoutSession(params: {
  auth?: RequestAuthContext;
  rawToken?: string | null;
}): Promise<{ loggedOut: true }> {
  if (params.auth) {
    await revokeToken(
      params.auth.tokenKey,
      params.auth.expiresAtMs,
      params.auth.user.id
    );
    invalidateAuthUserCache(params.auth.user.id);
    await writeAuditLog({
      actorId: params.auth.user.id,
      actorName: params.auth.user.name,
      actorRole: params.auth.user.role,
      action: 'Signed out of EduDrishti session',
      target: params.auth.user.email,
      category: 'auth',
    });
    return { loggedOut: true };
  }

  if (params.rawToken) {
    const info = tryExtractRevocationInfo(params.rawToken);
    if (info) {
      await revokeToken(info.tokenKey, info.expiresAtMs, info.sub);
      if (info.sub) {
        invalidateAuthUserCache(info.sub);
        const userRes = await query<DbUserRow>(
          `SELECT ${PUBLIC_USER_COLUMNS} FROM users WHERE id = $1 OR cognito_sub = $1 LIMIT 1`,
          [info.sub]
        );
        const actor = userRes.rows[0];
        if (actor) {
          await writeAuditLog({
            actorId: actor.id,
            actorName: actor.name,
            actorRole: actor.role,
            action: 'Signed out of EduDrishti session',
            target: actor.email,
            category: 'auth',
          });
        }
      }
    }
  }

  return { loggedOut: true };
}

export async function getCurrentUser(params: {
  user: AuthenticatedUser;
  portal?: PortalType;
}): Promise<{ user: AuthenticatedUser }> {
  if (params.portal && !isRoleAuthorizedForPortal(params.user.role, params.portal)) {
    throw new ForbiddenError(
      `Your account role (${params.user.role}) is not authorized for the ${params.portal} portal.`,
      'PORTAL_UNAUTHORIZED',
      { requiredPortal: params.portal, actualRole: params.user.role }
    );
  }

  const res = await query<DbUserRow>(
    `UPDATE users
     SET last_login_at = NOW()
     WHERE id = $1
     RETURNING ${PUBLIC_USER_COLUMNS}`,
    [params.user.id]
  );

  return {
    user: res.rows[0] ? mapDbUserToPublic(res.rows[0]) : params.user,
  };
}

export async function updateMyProfile(params: {
  user: AuthenticatedUser;
  rawBody: Record<string, unknown>;
}): Promise<{ user: AuthenticatedUser }> {
  const attemptedRestricted = RESTRICTED_PROFILE_FIELDS.filter(
    (field) => field in params.rawBody && params.rawBody[field] !== undefined
  );
  if (attemptedRestricted.length > 0) {
    throw new ForbiddenError(
      `Users cannot self-modify institution-managed fields: ${attemptedRestricted.join(', ')}.`,
      'ROLE_ELEVATION_FORBIDDEN',
      { restrictedFields: attemptedRestricted }
    );
  }

  const setClauses: string[] = [];
  const values: unknown[] = [];
  const pushSet = (column: string, value: unknown): void => {
    values.push(value);
    setClauses.push(`${column} = $${values.length}`);
  };

  if (params.rawBody.bio !== undefined) {
    pushSet('bio', String(params.rawBody.bio).slice(0, 1000));
  }
  if (params.rawBody.studyMode !== undefined) {
    pushSet('study_mode', String(params.rawBody.studyMode));
  }
  if (params.rawBody.availabilitySlots !== undefined) {
    pushSet(
      'availability_slots',
      (params.rawBody.availabilitySlots as string[]).map((v) => v.trim()).filter(Boolean)
    );
  }
  if (params.rawBody.subjects !== undefined) {
    pushSet(
      'subjects',
      (params.rawBody.subjects as string[]).map((v) => v.trim()).filter(Boolean)
    );
  }
  if (params.rawBody.skills !== undefined) {
    pushSet(
      'skills',
      (params.rawBody.skills as string[]).map((v) => v.trim()).filter(Boolean)
    );
  }
  if (params.rawBody.studyPreferences !== undefined) {
    pushSet(
      'study_preferences',
      (params.rawBody.studyPreferences as string[]).map((v) => v.trim()).filter(Boolean)
    );
  }
  if (params.rawBody.isTutor !== undefined) {
    pushSet('is_tutor', Boolean(params.rawBody.isTutor));
  }
  if (params.rawBody.notificationsEnabled !== undefined) {
    pushSet('notifications_enabled', Boolean(params.rawBody.notificationsEnabled));
  }
  if (params.rawBody.emailDigestEnabled !== undefined) {
    pushSet('email_digest_enabled', Boolean(params.rawBody.emailDigestEnabled));
  }

  let updatedUser = params.user;
  if (setClauses.length > 0) {
    values.push(params.user.id);
    const updatedRes = await query<DbUserRow>(
      `UPDATE users
       SET ${setClauses.join(', ')}
       WHERE id = $${values.length}
       RETURNING ${PUBLIC_USER_COLUMNS}`,
      values
    );
    if (updatedRes.rows[0]) {
      updatedUser = mapDbUserToPublic(updatedRes.rows[0]);
      invalidateAuthUserCache(params.user.id);
    }
  }

  await writeAuditLog({
    actorId: params.user.id,
    actorName: params.user.name,
    actorRole: params.user.role,
    action: 'Updated personal profile preferences',
    target: params.user.email,
    category: 'auth',
  });

  return { user: updatedUser };
}
