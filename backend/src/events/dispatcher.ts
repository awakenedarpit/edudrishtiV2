import { env } from '../config/env';
import { logger } from '../utils/logger';
import { processNotificationEvent } from './handlers';
import { parseNotificationEvent, type NotificationDomainEvent } from './types';

export interface EventBridgePutEventEntry {
  EventBusName: string;
  Source: string;
  DetailType: string;
  Detail: string;
  Time: Date;
}

export interface DispatchEventResult {
  mode: 'local' | 'eventbridge';
  queued: boolean;
  eventId: string;
  eventType: NotificationDomainEvent['eventType'];
  eventBridgeEntry?: EventBridgePutEventEntry;
}

/**
 * Local-first async event dispatcher.
 * - In `'local'` mode, schedules processing on the next tick so errors never block main API requests.
 * - In `'eventbridge'` mode, returns a structured EventBridge entry payload without requiring
 *   live AWS credentials or extra SDK packages in local development.
 */
export function dispatchNotificationEvent(rawEvent: NotificationDomainEvent): DispatchEventResult {
  const event = parseNotificationEvent(rawEvent);

  if (env.NOTIFICATIONS_EVENT_MODE === 'eventbridge') {
    if (!env.EVENTBRIDGE_BUS_NAME) {
      logger.warn(
        'EVENTBRIDGE_BUS_UNCONFIGURED',
        'NOTIFICATIONS_EVENT_MODE=eventbridge but EVENTBRIDGE_BUS_NAME is empty; returning payload without publishing',
        {
          meta: { eventId: event.eventId, eventType: event.eventType },
        }
      );
    }

    const entry: EventBridgePutEventEntry = {
      EventBusName: env.EVENTBRIDGE_BUS_NAME,
      Source: event.source ?? 'edudrishti.api',
      DetailType: event.eventType,
      Detail: JSON.stringify(event),
      Time: event.occurredAt ? new Date(event.occurredAt) : new Date(),
    };

    return {
      mode: 'eventbridge',
      queued: Boolean(env.EVENTBRIDGE_BUS_NAME),
      eventId: event.eventId,
      eventType: event.eventType,
      eventBridgeEntry: entry,
    };
  }

  setImmediate(() => {
    void processNotificationEvent(event).catch((err) => {
      logger.error('LOCAL_EVENT_DISPATCH_FAILED', 'Async local notification event failed', {
        meta: {
          eventId: event.eventId,
          eventType: event.eventType,
          error: err instanceof Error ? err.message : String(err),
        },
      });
    });
  });

  return {
    mode: 'local',
    queued: true,
    eventId: event.eventId,
    eventType: event.eventType,
  };
}
