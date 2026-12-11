import { PutCommand } from '@aws-sdk/lib-dynamodb';
import { randomUUID } from 'node:crypto';
import type { AuditCategory, AuditLogRecord, UserRole } from '../types';
import { docClient, ENV } from './awsClients';

export interface WriteAuditInput {
  actorId: string;
  actorName: string;
  actorRole: UserRole | 'SYSTEM';
  action: string;
  target: string;
  category: AuditCategory;
  metadata?: Record<string, unknown>;
}

export async function writeAuditLog(input: WriteAuditInput): Promise<AuditLogRecord> {
  const logId = randomUUID();
  const timestamp = new Date().toISOString();
  const record: AuditLogRecord = {
    logBucket: 'AUDIT',
    createdAt: `${timestamp}#${logId}`,
    logId,
    id: logId,
    actorId: input.actorId,
    actorName: input.actorName,
    actorRole: input.actorRole,
    action: input.action,
    target: input.target,
    category: input.category,
    metadata: input.metadata,
    timestamp,
  };

  await docClient.send(
    new PutCommand({
      TableName: ENV.auditTable,
      Item: record,
    })
  );

  return record;
}
