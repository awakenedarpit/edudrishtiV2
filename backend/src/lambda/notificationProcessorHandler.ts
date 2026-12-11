import type { SQSBatchItemFailure, SQSBatchResponse, SQSEvent, SQSRecord } from 'aws-lambda';
import { processNotificationEvent } from '../events/handlers';
import { logger } from '../utils/logger';

interface EventBridgeEnvelope {
  id?: string;
  source?: string;
  'detail-type'?: string;
  detail?: unknown;
  time?: string;
}

/**
 * Unwraps either an EventBridge envelope (`{ detail, 'detail-type', ... }`) or a
 * direct JSON domain event payload from an SQS record body.
 */
function parseSqsRecordBody(record: SQSRecord): unknown {
  const parsed = JSON.parse(record.body) as unknown;
  if (
    parsed &&
    typeof parsed === 'object' &&
    'detail' in parsed &&
    (parsed as EventBridgeEnvelope).detail &&
    typeof (parsed as EventBridgeEnvelope).detail === 'object'
  ) {
    const envelope = parsed as EventBridgeEnvelope;
    const detail = envelope.detail as Record<string, unknown>;
    return {
      ...detail,
      eventId: detail.eventId ?? envelope.id,
      eventType: detail.eventType ?? envelope['detail-type'],
      source: detail.source ?? envelope.source,
      occurredAt: detail.occurredAt ?? envelope.time,
    };
  }
  return parsed;
}

/**
 * AWS Lambda handler for SQS notification events with partial batch failure support.
 * Returns `batchItemFailures` for records that failed so SQS retries them and redrives
 * exhausted messages to the configured DLQ.
 */
export async function handler(event: SQSEvent): Promise<SQSBatchResponse> {
  const batchItemFailures: SQSBatchItemFailure[] = [];

  for (const record of event.Records ?? []) {
    try {
      const payload = parseSqsRecordBody(record);
      await processNotificationEvent(payload);
    } catch (err) {
      logger.error('SQS_NOTIFICATION_RECORD_FAILED', 'Failed to process SQS notification record', {
        meta: {
          messageId: record.messageId,
          error: err instanceof Error ? err.message : String(err),
        },
      });
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }

  return { batchItemFailures };
}
