/**
 * Controlled CLI Bootstrap Script for EduDrishti Neon PostgreSQL Super Admin.
 *
 * Reads configuration from CLI flags and/or environment variables:
 *   --email / SUPER_ADMIN_EMAIL
 *   --name  / SUPER_ADMIN_NAME
 *   --id    / SUPER_ADMIN_ID
 *   --password / TEMP_PASSWORD
 *   --active   (optional: skip first-login NEW_PASSWORD_REQUIRED challenge for dev)
 *
 * Never exposes any public HTTP endpoint and never stores or logs plaintext passwords.
 */

import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  CognitoIdentityProviderClient,
  DeliveryMediumType,
} from '@aws-sdk/client-cognito-identity-provider';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { env } from '../src/config/env';
import { closePool, withTransaction } from '../src/db/pool';
import {
  ALL_ADMIN_PERMISSIONS,
  getInitials,
  hashPassword,
  isStrongPassword,
  writeAuditLog,
} from '../src/services/common';
import { logger } from '../src/utils/logger';

interface CliArgs {
  email?: string;
  name?: string;
  memberId?: string;
  password?: string;
  active: boolean;
}

function parseCliArgs(argv: string[]): CliArgs {
  const result: CliArgs = { active: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--active') {
      result.active = true;
      continue;
    }
    const nextVal = (): string | undefined => {
      const eq = arg.indexOf('=');
      if (eq !== -1) return arg.slice(eq + 1);
      if (i + 1 < argv.length) {
        i += 1;
        return argv[i];
      }
      return undefined;
    };

    if (arg === '--email' || arg.startsWith('--email=')) {
      result.email = nextVal();
    } else if (arg === '--name' || arg.startsWith('--name=')) {
      result.name = nextVal();
    } else if (arg === '--id' || arg.startsWith('--id=')) {
      result.memberId = nextVal();
    } else if (arg === '--password' || arg.startsWith('--password=')) {
      result.password = nextVal();
    }
  }
  return result;
}

async function promptForPassword(): Promise<string> {
  let muted = false;
  const mutedOutput = new Writable({
    write(chunk, encoding, callback) {
      if (!muted) {
        process.stdout.write(chunk, encoding);
      }
      callback();
    },
  });

  const rl = createInterface({
    input: process.stdin,
    output: mutedOutput,
    terminal: true,
  });

  try {
    const answerPromise = rl.question(
      'Temporary password (min 8 chars, upper/lower/number): '
    );
    muted = true;
    const answer = await answerPromise;
    process.stdout.write('\n');
    return answer;
  } finally {
    rl.close();
  }
}

async function syncCognitoSuperAdmin(params: {
  email: string;
  name: string;
  memberId: string;
  tempPassword: string;
}): Promise<string | undefined> {
  if (!env.COGNITO_PROVISIONING_ENABLED) {
    return undefined;
  }

  const cognito = new CognitoIdentityProviderClient({
    region: env.COGNITO_REGION,
  });

  let cognitoSub: string | undefined;
  try {
    const existing = await cognito.send(
      new AdminGetUserCommand({
        UserPoolId: env.COGNITO_USER_POOL_ID,
        Username: params.email,
      })
    );
    cognitoSub =
      existing.UserAttributes?.find((a) => a.Name === 'sub')?.Value ||
      existing.Username;
  } catch {
    const created = await cognito.send(
      new AdminCreateUserCommand({
        UserPoolId: env.COGNITO_USER_POOL_ID,
        Username: params.email,
        TemporaryPassword: params.tempPassword,
        MessageAction: 'SUPPRESS',
        DesiredDeliveryMediums: [DeliveryMediumType.EMAIL],
        UserAttributes: [
          { Name: 'email', Value: params.email },
          { Name: 'email_verified', Value: 'true' },
          { Name: 'name', Value: params.name },
          { Name: 'custom:role', Value: 'SUPER_ADMIN' },
          { Name: 'custom:memberId', Value: params.memberId },
        ],
      })
    );
    cognitoSub =
      created.User?.Attributes?.find((a) => a.Name === 'sub')?.Value ||
      created.User?.Username;
  }

  await cognito.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: env.COGNITO_USER_POOL_ID,
      Username: params.email,
      GroupName: 'SUPER_ADMIN',
    })
  );

  return cognitoSub;
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));

  const email = (args.email || process.env.SUPER_ADMIN_EMAIL || '')
    .trim()
    .toLowerCase();
  const name = (args.name || process.env.SUPER_ADMIN_NAME || '').trim();
  const memberId = (args.memberId || process.env.SUPER_ADMIN_ID || '').trim();
  let tempPassword = args.password || process.env.TEMP_PASSWORD || '';

  if (!email || !name || !memberId) {
    throw new Error(
      'Missing required fields. Provide SUPER_ADMIN_EMAIL, SUPER_ADMIN_NAME, SUPER_ADMIN_ID, and TEMP_PASSWORD (via env or --email/--name/--id/--password CLI flags).'
    );
  }

  if (!tempPassword && process.stdin.isTTY) {
    tempPassword = await promptForPassword();
  }

  if (!tempPassword) {
    throw new Error(
      'Missing temporary password. Provide TEMP_PASSWORD env var, --password flag, or enter via TTY.'
    );
  }

  if (!isStrongPassword(tempPassword)) {
    throw new Error(
      'TEMP_PASSWORD must be at least 8 characters and include uppercase, lowercase, and a number.'
    );
  }

  const cognitoSub = await syncCognitoSuperAdmin({
    email,
    name,
    memberId,
    tempPassword,
  });

  const passwordHash = hashPassword(tempPassword);
  const mustChangePassword = !args.active;
  const initials = getInitials(name);

  try {
    const result = await withTransaction(async (client) => {
      const byEmail = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1',
        [email]
      );
      const byMemberId = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE UPPER(member_id) = UPPER($1) LIMIT 1',
        [memberId]
      );

      if (
        byEmail.rows[0] &&
        byMemberId.rows[0] &&
        byEmail.rows[0].id !== byMemberId.rows[0].id
      ) {
        throw new Error(
          `Conflict: email '${email}' and member ID '${memberId}' belong to different accounts.`
        );
      }

      const existingId = byEmail.rows[0]?.id || byMemberId.rows[0]?.id;

      if (existingId) {
        await client.query(
          `UPDATE users
           SET cognito_sub = COALESCE($1, cognito_sub),
               email = $2,
               member_id = $3,
               name = $4,
               avatar_initials = $5,
               role = 'SUPER_ADMIN',
               status = 'ACTIVE',
               permissions = $6,
               password_hash = $7,
               must_change_password = $8
           WHERE id = $9`,
          [
            cognitoSub ?? null,
            email,
            memberId,
            name,
            initials,
            ALL_ADMIN_PERMISSIONS,
            passwordHash,
            mustChangePassword,
            existingId,
          ]
        );

        await writeAuditLog(
          {
            actorId: 'BOOTSTRAP_NEON_CLI',
            actorName: 'Neon Bootstrap CLI',
            actorRole: 'SYSTEM',
            action: `Updated bootstrapped SUPER_ADMIN (${memberId})`,
            target: email,
            category: 'admin',
            metadata: { mustChangePassword, cognitoSynced: Boolean(cognitoSub) },
          },
          client
        );

        return { mode: 'updated' as const, userId: existingId };
      }

      const userId = cognitoSub || randomUUID();
      await client.query(
        `INSERT INTO users (
           id, cognito_sub, email, member_id, name, avatar_initials,
           role, status, permissions, password_hash, must_change_password, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'SUPER_ADMIN', 'ACTIVE', $7, $8, $9, 'BOOTSTRAP_NEON_CLI')`,
        [
          userId,
          cognitoSub ?? null,
          email,
          memberId,
          name,
          initials,
          ALL_ADMIN_PERMISSIONS,
          passwordHash,
          mustChangePassword,
        ]
      );

      await writeAuditLog(
        {
          actorId: 'BOOTSTRAP_NEON_CLI',
          actorName: 'Neon Bootstrap CLI',
          actorRole: 'SYSTEM',
          action: `Bootstrapped initial SUPER_ADMIN (${memberId})`,
          target: email,
          category: 'admin',
          metadata: { mustChangePassword, cognitoSynced: Boolean(cognitoSub) },
        },
        client
      );

      return { mode: 'created' as const, userId };
    });

    logger.security(
      'SUPER_ADMIN_BOOTSTRAPPED',
      `${result.mode === 'created' ? 'Provisioned' : 'Updated'} SUPER_ADMIN ${email} via Neon CLI.`,
      {
        actorId: result.userId,
        actorRole: 'SUPER_ADMIN',
        meta: { memberId, mustChangePassword },
      }
    );

    console.log(
      `Neon Super Admin ${result.mode === 'created' ? 'bootstrap complete' : 'updated cleanly'}:`
    );
    console.log(`  User ID:              ${result.userId}`);
    console.log(`  Email:                ${email}`);
    console.log(`  Member ID:            ${memberId}`);
    console.log(`  Role:                 SUPER_ADMIN`);
    console.log(`  mustChangePassword:   ${mustChangePassword}`);
    console.log(`  Cognito Synced:       ${Boolean(cognitoSub)}`);
  } finally {
    await closePool();
  }
}

main().catch((err) => {
  console.error(
    'Neon bootstrap failed:',
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});
