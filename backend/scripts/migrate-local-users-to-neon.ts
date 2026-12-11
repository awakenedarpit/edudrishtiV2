/**
 * Idempotent CLI script to migrate existing accounts from
 * `backend/data/edudrishti.db.json` into Neon PostgreSQL `users`.
 *
 * - Runs inside a single database transaction (`withTransaction`).
 * - Skips any account whose `id`, `LOWER(email)`, or `UPPER(member_id)` already
 *   exists in Neon so existing Neon accounts or passwords are NEVER overwritten.
 * - Never prints or logs `password_hash` or any secrets.
 */

import fs from 'node:fs';
import path from 'node:path';
import { resolveBackendRoot } from '../src/config/env';
import { closePool, withTransaction } from '../src/db/pool';
import type { LocalDatabaseData, LocalUserRecord } from '../src/local/localDb';
import { getInitials, writeAuditLog } from '../src/services/common';
import { logger } from '../src/utils/logger';

interface MigratedSummary {
  id: string;
  email: string;
  memberId: string;
  role: string;
  status: string;
}

interface SkippedSummary extends MigratedSummary {
  reason: string;
}

function resolveLocalDbPath(): string {
  const custom = process.env.LOCAL_DB_PATH?.trim();
  if (custom) {
    return path.resolve(custom);
  }
  return path.join(resolveBackendRoot(), 'data', 'edudrishti.db.json');
}

function toStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function toNullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function toTimestampOrNull(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

async function migrateUsers(localUsers: LocalUserRecord[]): Promise<{
  migrated: MigratedSummary[];
  skipped: SkippedSummary[];
}> {
  return withTransaction(async (client) => {
    const migrated: MigratedSummary[] = [];
    const skipped: SkippedSummary[] = [];

    for (const user of localUsers) {
      const id = typeof user.userId === 'string' ? user.userId.trim() : '';
      const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
      const memberId = typeof user.memberId === 'string' ? user.memberId.trim() : '';
      const name = typeof user.name === 'string' ? user.name.trim() : '';

      if (!id || !email || !memberId || !name || !user.role) {
        throw new Error(
          `Invalid local user record encountered (missing id/email/memberId/name/role for email=${email || 'unknown'}).`
        );
      }

      const cognitoSub = toNullableString(user.cognitoSub);

      const existing = await client.query<{
        id: string;
        email: string;
        member_id: string;
        cognito_sub: string | null;
      }>(
        `SELECT id, email, member_id, cognito_sub
         FROM users
         WHERE id = $1
            OR LOWER(email) = LOWER($2)
            OR UPPER(member_id) = UPPER($3)
            OR ($4::text IS NOT NULL AND cognito_sub = $4)
         LIMIT 1`,
        [id, email, memberId, cognitoSub]
      );

      if ((existing.rowCount ?? 0) > 0) {
        const match = existing.rows[0];
        const reasons: string[] = [];
        if (match.id === id) reasons.push('id');
        if (match.email.toLowerCase() === email) reasons.push('email');
        if (match.member_id.toUpperCase() === memberId.toUpperCase()) reasons.push('member_id');
        if (cognitoSub && match.cognito_sub === cognitoSub) reasons.push('cognito_sub');

        skipped.push({
          id,
          email,
          memberId,
          role: user.role,
          status: user.status || 'ACTIVE',
          reason: `already exists (matched ${reasons.join(', ') || 'existing record'})`,
        });
        continue;
      }

      const status = user.status || 'ACTIVE';
      const avatarInitials = toNullableString(user.avatarInitials) || getInitials(name);
      const permissions = toStringArray(user.permissions);
      const branch = toNullableString(user.branch);
      const semester = toNullableNumber(user.semester);
      const academicYear = toNullableString(user.academicYear);
      const passwordHash =
        typeof user.passwordHash === 'string' && user.passwordHash.length > 0
          ? user.passwordHash
          : null;
      const mustChangePassword = Boolean(user.mustChangePassword);
      const bio = typeof user.bio === 'string' ? user.bio : '';
      const studyMode = toNullableString(user.studyMode);
      const subjects = toStringArray(user.subjects);
      const skills = toStringArray(user.skills);
      const studyPreferences = toStringArray(user.studyPreferences);
      const availabilitySlots = toStringArray(user.availabilitySlots);
      const isTutor = Boolean(user.isTutor);
      const notificationsEnabled =
        typeof user.notificationsEnabled === 'boolean' ? user.notificationsEnabled : true;
      const emailDigestEnabled =
        typeof user.emailDigestEnabled === 'boolean' ? user.emailDigestEnabled : false;
      const createdBy = toNullableString(user.createdBy);
      const lastLoginAt = toTimestampOrNull(user.lastLoginAt);
      const createdAt = toTimestampOrNull(user.createdAt) ?? new Date().toISOString();
      const updatedAt = toTimestampOrNull(user.updatedAt) ?? createdAt;

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (
           id, cognito_sub, email, member_id, name, avatar_initials,
           role, status, permissions, branch, semester, academic_year,
           password_hash, must_change_password, bio, study_mode,
           subjects, skills, study_preferences, availability_slots,
           is_tutor, notifications_enabled, email_digest_enabled,
           created_by, last_login_at, created_at, updated_at
         )
         VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9, $10, $11, $12,
           $13, $14, $15, $16,
           $17, $18, $19, $20,
           $21, $22, $23,
           $24, $25, $26, $27
         )
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [
          id,
          cognitoSub,
          email,
          memberId,
          name,
          avatarInitials,
          user.role,
          status,
          permissions,
          branch,
          semester,
          academicYear,
          passwordHash,
          mustChangePassword,
          bio,
          studyMode,
          subjects,
          skills,
          studyPreferences,
          availabilitySlots,
          isTutor,
          notificationsEnabled,
          emailDigestEnabled,
          createdBy,
          lastLoginAt,
          createdAt,
          updatedAt,
        ]
      );

      if ((inserted.rowCount ?? 0) > 0) {
        migrated.push({
          id,
          email,
          memberId,
          role: user.role,
          status,
        });
      } else {
        skipped.push({
          id,
          email,
          memberId,
          role: user.role,
          status,
          reason: 'skipped on conflict',
        });
      }
    }

    if (migrated.length > 0) {
      await writeAuditLog(
        {
          actorId: 'MIGRATE_LOCAL_USERS_CLI',
          actorName: 'Local Users Migration CLI',
          actorRole: 'SYSTEM',
          action: `Migrated ${migrated.length} local user account(s) into Neon PostgreSQL`,
          target: 'users',
          category: 'admin',
          metadata: {
            migratedCount: migrated.length,
            skippedCount: skipped.length,
            emails: migrated.map((item) => item.email),
          },
        },
        client
      );
    }

    return { migrated, skipped };
  });
}

async function main(): Promise<void> {
  const dbPath = resolveLocalDbPath();
  if (!fs.existsSync(dbPath)) {
    throw new Error(`Local database file not found at ${dbPath}`);
  }

  const raw = fs.readFileSync(dbPath, 'utf8');
  const parsed = JSON.parse(raw) as Partial<LocalDatabaseData>;
  const localUsers = Array.isArray(parsed.users) ? parsed.users : [];

  try {
    const { migrated, skipped } = await migrateUsers(localUsers);

    logger.info(
      'MIGRATE_LOCAL_USERS_COMPLETE',
      `Local users migration finished: ${migrated.length} migrated, ${skipped.length} skipped.`,
      {
        meta: {
          totalLocalUsers: localUsers.length,
          migratedCount: migrated.length,
          skippedCount: skipped.length,
        },
      }
    );

    console.log('Local users -> Neon PostgreSQL migration summary:');
    console.log(`  Source file:      ${dbPath}`);
    console.log(`  Local users read: ${localUsers.length}`);
    console.log(`  Migrated:         ${migrated.length}`);
    console.log(`  Skipped:          ${skipped.length}`);

    for (const user of migrated) {
      console.log(
        `  [MIGRATED] ${user.email} | ${user.memberId} | ${user.role} | ${user.status} | id=${user.id}`
      );
    }
    for (const user of skipped) {
      console.log(
        `  [SKIPPED]  ${user.email} | ${user.memberId} | ${user.role} | ${user.status} | ${user.reason}`
      );
    }
  } finally {
    await closePool();
  }
}

main().catch((err) => {
  console.error(
    'Local users migration failed:',
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});
