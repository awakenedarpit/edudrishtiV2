/**
 * Controlled CLI Bootstrap Script for Local-First EduDrishti Super Admin.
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

import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { createLocalDb, hashPassword, type LocalUserRecord } from '../src/local/localDb';
import { createLogger, loadLocalEnvFile } from '../src/local/logger';
import { isStrongPassword } from '../src/local/server';
import type { AdminPermission } from '../src/types';

const ALL_ADMIN_PERMISSIONS: AdminPermission[] = [
  'manage_students',
  'manage_admins',
  'manage_pyqs',
  'manage_resources',
  'manage_academics',
  'view_audit_logs',
];

interface CliArgs {
  email?: string;
  name?: string;
  memberId?: string;
  password?: string;
  active: boolean;
  dbPath?: string;
  logPath?: string;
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
    } else if (arg === '--db' || arg.startsWith('--db=')) {
      result.dbPath = nextVal();
    } else if (arg === '--log' || arg.startsWith('--log=')) {
      result.logPath = nextVal();
    }
  }
  return result;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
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

async function main(): Promise<void> {
  loadLocalEnvFile();
  const args = parseCliArgs(process.argv.slice(2));

  const email = (args.email || process.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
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
      'Missing required fields. Provide SUPER_ADMIN_EMAIL, SUPER_ADMIN_NAME, SUPER_ADMIN_ID, and TEMP_PASSWORD (via env or --email/--name/--id/--password CLI flags).'
    );
  }

  if (!isStrongPassword(tempPassword)) {
    throw new Error(
      'TEMP_PASSWORD must be at least 8 characters and include uppercase, lowercase, and a number.'
    );
  }

  const db = createLocalDb(args.dbPath);
  const logger = createLogger({ logPath: args.logPath, consoleOutput: false });

  const existingByEmail = db.findUserByEmail(email);
  const existingById = db.findUserByMemberId(memberId);

  if (existingByEmail && existingById && existingByEmail.userId !== existingById.userId) {
    throw new Error(
      `Conflict: email '${email}' and member ID '${memberId}' belong to different accounts.`
    );
  }

  const existing = existingByEmail || existingById;
  const now = new Date().toISOString();
  const passwordHash = hashPassword(tempPassword);
  const mustChangePassword = !args.active;

  if (existing) {
    existing.name = name;
    existing.email = email;
    existing.memberId = memberId;
    existing.avatarInitials = getInitials(name);
    existing.role = 'SUPER_ADMIN';
    existing.status = 'ACTIVE';
    existing.permissions = [...ALL_ADMIN_PERMISSIONS];
    existing.passwordHash = passwordHash;
    existing.mustChangePassword = mustChangePassword;
    existing.updatedAt = now;
    db.save();

    db.appendAuditLog({
      actorId: 'BOOTSTRAP_LOCAL_CLI',
      actorName: 'Local Bootstrap CLI',
      actorRole: 'SYSTEM',
      action: `Updated bootstrapped SUPER_ADMIN (${memberId})`,
      target: email,
      category: 'admin',
      metadata: { mustChangePassword },
    });
    logger.security('SUPER_ADMIN_BOOTSTRAPPED', `Updated SUPER_ADMIN ${email} via local CLI.`, {
      actorId: existing.userId,
      actorRole: 'SUPER_ADMIN',
      meta: { memberId, mustChangePassword },
    });

    console.log('Local Super Admin updated cleanly:');
    console.log(`  User ID:              ${existing.userId}`);
    console.log(`  Email:                ${email}`);
    console.log(`  Member ID:            ${memberId}`);
    console.log(`  Role:                 SUPER_ADMIN`);
    console.log(`  mustChangePassword:   ${mustChangePassword}`);
    console.log(`  DB Path:              ${db.dbPath}`);
    return;
  }

  const userId = randomUUID();
  const record: LocalUserRecord = {
    userId,
    email,
    name,
    avatarInitials: getInitials(name),
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
    memberId,
    permissions: [...ALL_ADMIN_PERMISSIONS],
    passwordHash,
    mustChangePassword,
    createdAt: now,
    updatedAt: now,
    createdBy: 'BOOTSTRAP_LOCAL_CLI',
  };

  db.getSnapshot().users.push(record);
  db.save();

  db.appendAuditLog({
    actorId: 'BOOTSTRAP_LOCAL_CLI',
    actorName: 'Local Bootstrap CLI',
    actorRole: 'SYSTEM',
    action: `Bootstrapped initial SUPER_ADMIN (${memberId})`,
    target: email,
    category: 'admin',
    metadata: { mustChangePassword },
  });
  logger.security('SUPER_ADMIN_BOOTSTRAPPED', `Provisioned SUPER_ADMIN ${email} via local CLI.`, {
    actorId: userId,
    actorRole: 'SUPER_ADMIN',
    meta: { memberId, mustChangePassword },
  });

  console.log('Local Super Admin bootstrap complete:');
  console.log(`  User ID:              ${userId}`);
  console.log(`  Email:                ${email}`);
  console.log(`  Member ID:            ${memberId}`);
  console.log(`  Role:                 SUPER_ADMIN`);
  console.log(`  mustChangePassword:   ${mustChangePassword}`);
  console.log(`  DB Path:              ${db.dbPath}`);
}

main().catch((err) => {
  console.error('Local bootstrap failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
