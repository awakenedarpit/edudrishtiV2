import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import type { AdminPermission, AuthContext, AuthorizedEvent, UserRecord, UserRole } from '../types';
import { docClient, ENV } from './awsClients';
import { forbidden, unauthorized } from './http';

export type AuthResult =
  | { ok: true; auth: AuthContext }
  | { ok: false; response: APIGatewayProxyStructuredResultV2 };

/**
 * Extracts verified Cognito JWT claims from API Gateway v2 HTTP API authorizer
 * and fetches the authoritative user profile from DynamoDB.
 * Never trusts client-supplied role or status headers.
 */
export async function requireAuth(event: AuthorizedEvent): Promise<AuthResult> {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  if (!claims) {
    return { ok: false, response: unauthorized('Missing verified JWT claims.') };
  }

  const sub = typeof claims.sub === 'string' ? claims.sub : '';
  const emailClaim = typeof claims.email === 'string' ? claims.email.toLowerCase() : '';
  const usernameClaim =
    typeof claims['cognito:username'] === 'string' ? claims['cognito:username'] : '';

  if (!sub && !emailClaim && !usernameClaim) {
    return { ok: false, response: unauthorized('JWT claims lack user identity.') };
  }

  let user: UserRecord | undefined;

  // Primary lookup by userId = Cognito sub
  if (sub) {
    const byId = await docClient.send(
      new GetCommand({
        TableName: ENV.usersTable,
        Key: { userId: sub },
      })
    );
    user = byId.Item as UserRecord | undefined;
  }

  // Fallback lookup by email GSI if record was keyed differently
  if (!user && emailClaim) {
    const byEmail = await docClient.send(
      new QueryCommand({
        TableName: ENV.usersTable,
        IndexName: 'EmailIndex',
        KeyConditionExpression: 'email = :email',
        ExpressionAttributeValues: { ':email': emailClaim },
        Limit: 1,
      })
    );
    user = byEmail.Items?.[0] as UserRecord | undefined;
  }

  if (!user) {
    return {
      ok: false,
      response: forbidden('User account is not provisioned in EduDrishti directory.'),
    };
  }

  if (user.status !== 'ACTIVE') {
    return {
      ok: false,
      response: forbidden('Your account is inactive. Please contact your institution administrator.'),
    };
  }

  return {
    ok: true,
    auth: {
      user,
      claims: claims as Record<string, string | number | boolean | string[]>,
    },
  };
}

export function requireRole(
  auth: AuthContext,
  allowedRoles: UserRole[]
): APIGatewayProxyStructuredResultV2 | null {
  if (!allowedRoles.includes(auth.user.role)) {
    return forbidden(
      `Role '${auth.user.role}' is not authorized for this action. Required: ${allowedRoles.join(' or ')}.`
    );
  }
  return null;
}

export function requirePermission(
  auth: AuthContext,
  permission: AdminPermission
): APIGatewayProxyStructuredResultV2 | null {
  if (auth.user.role === 'SUPER_ADMIN') {
    return null;
  }
  if (auth.user.role !== 'ADMIN') {
    return forbidden('Administrator privileges required.');
  }
  const perms = auth.user.permissions || [];
  if (!perms.includes(permission)) {
    return forbidden(`Missing required administrator permission: '${permission}'.`);
  }
  return null;
}
