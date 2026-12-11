/**
 * Secure CLI Bootstrap Script for the First EduDrishti Super Admin.
 *
 * Provisions the initial SUPER_ADMIN in Amazon Cognito (with ForceChangePassword /
 * NEW_PASSWORD_REQUIRED challenge), assigns them to the SUPER_ADMIN group,
 * stores their authoritative profile in DynamoDB (without any password!),
 * and writes an immutable bootstrap entry to EduDrishtiAuditLogs.
 *
 * Usage:
 *   USER_POOL_ID=... USERS_TABLE=... AUDIT_TABLE=... \
 *   SUPER_ADMIN_EMAIL=admin@college.edu SUPER_ADMIN_NAME="Dr. A. Sharma" \
 *   SUPER_ADMIN_ID=ADM-SUPER-001 TEMP_PASSWORD='StrongTempPassword!9' \
 *   npm run bootstrap:super-admin
 */

import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  AdminGetUserCommand,
  DeliveryMediumType,
} from '@aws-sdk/client-cognito-identity-provider';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { writeAuditLog } from '../src/lib/audit';
import { cognitoClient, docClient } from '../src/lib/awsClients';
import { getInitials } from '../src/lib/http';
import type { AdminPermission, UserRecord } from '../src/types';

const ALL_PERMISSIONS: AdminPermission[] = [
  'manage_students',
  'manage_admins',
  'manage_pyqs',
  'manage_resources',
  'manage_academics',
  'view_audit_logs',
];

function requireEnv(name: string): string {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

async function main(): Promise<void> {
  const userPoolId = requireEnv('USER_POOL_ID');
  const usersTable = requireEnv('USERS_TABLE');
  const auditTable = requireEnv('AUDIT_TABLE');
  const email = requireEnv('SUPER_ADMIN_EMAIL').toLowerCase();
  const name = requireEnv('SUPER_ADMIN_NAME');
  const memberId = requireEnv('SUPER_ADMIN_ID');
  const tempPassword = requireEnv('TEMP_PASSWORD');

  if (tempPassword.length < 8) {
    throw new Error('TEMP_PASSWORD must be at least 8 characters and meet Cognito password policy.');
  }

  // Ensure audit helper targets the configured AUDIT_TABLE
  process.env.AUDIT_TABLE = auditTable;

  let cognitoSub = '';

  try {
    const existing = await cognitoClient.send(
      new AdminGetUserCommand({
        UserPoolId: userPoolId,
        Username: email,
      })
    );
    cognitoSub =
      existing.UserAttributes?.find((a) => a.Name === 'sub')?.Value || existing.Username || email;
    console.log(`Cognito user ${email} already exists (sub=${cognitoSub}). Ensuring group & DynamoDB profile...`);
  } catch {
    const created = await cognitoClient.send(
      new AdminCreateUserCommand({
        UserPoolId: userPoolId,
        Username: email,
        TemporaryPassword: tempPassword,
        MessageAction: 'SUPPRESS',
        DesiredDeliveryMediums: [DeliveryMediumType.EMAIL],
        UserAttributes: [
          { Name: 'email', Value: email },
          { Name: 'email_verified', Value: 'true' },
          { Name: 'name', Value: name },
          { Name: 'custom:role', Value: 'SUPER_ADMIN' },
          { Name: 'custom:memberId', Value: memberId },
        ],
      })
    );
    cognitoSub =
      created.User?.Attributes?.find((a) => a.Name === 'sub')?.Value ||
      created.User?.Username ||
      email;
    console.log(`Created Cognito SUPER_ADMIN ${email} (sub=${cognitoSub}) in FORCE_CHANGE_PASSWORD state.`);
  }

  await cognitoClient.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: userPoolId,
      Username: email,
      GroupName: 'SUPER_ADMIN',
    })
  );

  const now = new Date().toISOString();
  const profile: UserRecord = {
    userId: cognitoSub,
    cognitoSub,
    email,
    name,
    avatarInitials: getInitials(name),
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
    memberId,
    permissions: ALL_PERMISSIONS,
    createdAt: now,
    updatedAt: now,
    createdBy: 'BOOTSTRAP_CLI',
  };

  await docClient.send(
    new PutCommand({
      TableName: usersTable,
      Item: profile,
    })
  );

  await writeAuditLog({
    actorId: 'BOOTSTRAP_CLI',
    actorName: 'System Bootstrap CLI',
    actorRole: 'SYSTEM',
    action: `Bootstrapped initial SUPER_ADMIN (${memberId})`,
    target: email,
    category: 'admin',
    metadata: { userPoolId, cognitoSub },
  });

  console.log('Bootstrap complete!');
  console.log(`  Email:     ${email}`);
  console.log(`  Member ID: ${memberId}`);
  console.log(`  User ID:   ${cognitoSub}`);
  console.log('  Next step: Sign in via the Admin Portal and complete the NEW_PASSWORD_REQUIRED prompt.');
}

main().catch((err) => {
  console.error('Bootstrap failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
