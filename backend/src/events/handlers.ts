import { query } from '../db/pool';
import { createNotification } from '../services/common';
import {
  sendNotificationEmail,
  type NotificationEmailCategory,
} from '../services/emailService';
import { getNotificationPreferencesByUserId } from '../services/notificationsService';
import { logger } from '../utils/logger';
import {
  isEssentialEventType,
  parseNotificationEvent,
  type NotificationDomainEvent,
} from './types';

export interface NotificationRenderSpec {
  notificationType: string;
  emailCategory: NotificationEmailCategory;
  preferenceKey:
    | 'peerMatchingEnabled'
    | 'studyGroupsEnabled'
    | 'tutoringEnabled'
    | 'resourcesEnabled'
    | 'essential';
  title: string;
  message: string;
  emailSubject: string;
  relatedEntityType: string;
  relatedEntityId: string;
  actionPath?: string;
}

export type ProcessEventOutcome =
  | {
      status: 'PROCESSED';
      eventId: string;
      eventType: NotificationDomainEvent['eventType'];
      notificationId?: string;
      inAppSkipped: boolean;
      emailAttempted: boolean;
      emailDelivered: boolean;
      emailSimulated: boolean;
    }
  | {
      status: 'DUPLICATE_SKIPPED';
      eventId: string;
      eventType: NotificationDomainEvent['eventType'];
    };

function buildNotificationSpec(event: NotificationDomainEvent): NotificationRenderSpec {
  switch (event.eventType) {
    case 'PeerMatchCreated': {
      const subjectSuffix = event.subject ? ` for ${event.subject}` : '';
      const actor = event.actorName || 'A peer';
      return {
        notificationType: 'PEER_MATCH_REQUEST',
        emailCategory: 'peer_matching',
        preferenceKey: 'peerMatchingEnabled',
        title: 'New Peer Match',
        message: `${actor} matched with you${subjectSuffix}.`,
        emailSubject: `EduDrishti: New Peer Match${subjectSuffix}`,
        relatedEntityType: 'peer_match',
        relatedEntityId: event.matchId,
        actionPath: `/peer-connect/matches/${event.matchId}`,
      };
    }
    case 'PeerMatchUpdated': {
      const subjectSuffix = event.subject ? ` for ${event.subject}` : '';
      return {
        notificationType: 'MATCH_REQUEST_ACCEPTED',
        emailCategory: 'peer_matching',
        preferenceKey: 'peerMatchingEnabled',
        title: `Peer Match ${event.status}`,
        message: `Your peer match${subjectSuffix} was updated to ${event.status}.`,
        emailSubject: `EduDrishti: Peer Match ${event.status}`,
        relatedEntityType: 'peer_match',
        relatedEntityId: event.matchId,
        actionPath: `/peer-connect/matches/${event.matchId}`,
      };
    }
    case 'StudyGroupInvitationCreated': {
      const inviter = event.actorName ? `${event.actorName} invited` : 'You were invited';
      return {
        notificationType: 'GROUP_JOIN_REQUEST',
        emailCategory: 'study_groups',
        preferenceKey: 'studyGroupsEnabled',
        title: 'Study Group Invitation',
        message: `${inviter} you to join "${event.groupName}".`,
        emailSubject: `EduDrishti: Invitation to join ${event.groupName}`,
        relatedEntityType: 'study_group',
        relatedEntityId: event.groupId,
        actionPath: `/study-groups/${event.groupId}`,
      };
    }
    case 'StudyGroupMemberJoined': {
      return {
        notificationType: 'GROUP_JOIN_APPROVED',
        emailCategory: 'study_groups',
        preferenceKey: 'studyGroupsEnabled',
        title: 'New Study Group Member',
        message: `${event.memberName} joined "${event.groupName}".`,
        emailSubject: `EduDrishti: ${event.memberName} joined ${event.groupName}`,
        relatedEntityType: 'study_group',
        relatedEntityId: event.groupId,
        actionPath: `/study-groups/${event.groupId}`,
      };
    }
    case 'TutoringRequestCreated': {
      const requester = event.actorName || 'A student';
      const topicSuffix = event.topic ? ` — ${event.topic}` : '';
      return {
        notificationType: 'TUTORING_REQUEST',
        emailCategory: 'tutoring',
        preferenceKey: 'tutoringEnabled',
        title: 'New Tutoring Request',
        message: `${requester} requested tutoring in ${event.subject}${topicSuffix}.`,
        emailSubject: `EduDrishti: Tutoring request for ${event.subject}`,
        relatedEntityType: 'tutoring_request',
        relatedEntityId: event.requestId,
        actionPath: `/tutoring/requests/${event.requestId}`,
      };
    }
    case 'ResourcePublished': {
      const subjectSuffix = event.subject ? ` (${event.subject})` : '';
      return {
        notificationType: 'RESOURCE_PUBLISHED',
        emailCategory: 'resources',
        preferenceKey: 'resourcesEnabled',
        title: 'New Resource Published',
        message: `"${event.title}"${subjectSuffix} is now available.`,
        emailSubject: `EduDrishti: New Resource — ${event.title}`,
        relatedEntityType: 'resource',
        relatedEntityId: event.resourceId,
        actionPath: `/resources/${event.resourceId}`,
      };
    }
    case 'AccountStatusChanged': {
      const reasonSuffix = event.reason ? ` Reason: ${event.reason}` : '';
      return {
        notificationType: 'ACCOUNT_STATUS_CHANGED',
        emailCategory: 'account_security',
        preferenceKey: 'essential',
        title: 'Account Status Updated',
        message: `Your EduDrishti account status is now ${event.status}.${reasonSuffix}`,
        emailSubject: `EduDrishti Security Notice: Account status ${event.status}`,
        relatedEntityType: 'user',
        relatedEntityId: event.recipientUserId,
        actionPath: '/settings',
      };
    }
    case 'AdminAnnouncement': {
      return {
        notificationType: 'ADMIN_ANNOUNCEMENT',
        emailCategory: 'admin_announcement',
        preferenceKey: 'essential',
        title: event.title,
        message: event.message,
        emailSubject: `EduDrishti Announcement: ${event.title}`,
        relatedEntityType: 'announcement',
        relatedEntityId: event.announcementId,
        actionPath: '/notifications',
      };
    }
  }
}

async function claimProcessedEvent(event: NotificationDomainEvent): Promise<boolean> {
  const inserted = await query<{ event_id: string }>(
    `INSERT INTO processed_events (event_id, event_type, source, status, attempts, processed_at, metadata)
     VALUES ($1, $2, $3, 'PROCESSING', 1, NOW(), $4::jsonb)
     ON CONFLICT (event_id) DO NOTHING
     RETURNING event_id`,
    [
      event.eventId,
      event.eventType,
      event.source ?? 'edudrishti.api',
      JSON.stringify({ recipientUserId: event.recipientUserId }),
    ]
  );

  if (inserted.rows[0]?.event_id) {
    return true;
  }

  // Allow retry only when a previous attempt recorded FAILED.
  const reclaimed = await query<{ event_id: string }>(
    `UPDATE processed_events
     SET status = 'PROCESSING',
         attempts = attempts + 1,
         last_error = NULL,
         processed_at = NOW()
     WHERE event_id = $1 AND status = 'FAILED'
     RETURNING event_id`,
    [event.eventId]
  );

  return Boolean(reclaimed.rows[0]?.event_id);
}

async function markEventProcessed(eventId: string): Promise<void> {
  await query(
    `UPDATE processed_events
     SET status = 'PROCESSED',
         last_error = NULL,
         processed_at = NOW()
     WHERE event_id = $1`,
    [eventId]
  );
}

async function markEventFailed(eventId: string, err: unknown): Promise<void> {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const sanitized = rawMessage
    .replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, 'postgresql://[REDACTED]@')
    .slice(0, 500);
  await query(
    `UPDATE processed_events
     SET status = 'FAILED',
         last_error = $2,
         processed_at = NOW()
     WHERE event_id = $1`,
    [eventId, sanitized]
  );
}

/**
 * Validates and processes a single domain notification event idempotently.
 * Honors user notification preferences for optional categories while NEVER skipping
 * essential account/security notices or admin announcements.
 */
export async function processNotificationEvent(
  rawEvent: unknown
): Promise<ProcessEventOutcome> {
  const event = parseNotificationEvent(rawEvent);
  const claimed = await claimProcessedEvent(event);

  if (!claimed) {
    logger.debug('EVENT_DUPLICATE_SKIPPED', 'Skipping already processed notification event', {
      meta: { eventId: event.eventId, eventType: event.eventType },
    });
    return {
      status: 'DUPLICATE_SKIPPED',
      eventId: event.eventId,
      eventType: event.eventType,
    };
  }

  try {
    const spec = buildNotificationSpec(event);
    const essential = isEssentialEventType(event.eventType);
    const preferences = await getNotificationPreferencesByUserId(event.recipientUserId);

    const inAppAllowed =
      essential ||
      spec.preferenceKey === 'essential' ||
      Boolean(preferences[spec.preferenceKey]);

    let notificationId: string | undefined;
    if (inAppAllowed) {
      notificationId = await createNotification({
        userId: event.recipientUserId,
        type: spec.notificationType,
        title: spec.title,
        description: spec.message,
        message: spec.message,
        relatedEntityType: spec.relatedEntityType,
        relatedEntityId: spec.relatedEntityId,
        dedupKey: event.eventId,
        actionPath: spec.actionPath,
        metadata: {
          eventId: event.eventId,
          eventType: event.eventType,
          ...(event.metadata ?? {}),
        },
      });
    }

    const emailAllowed = essential || (inAppAllowed && preferences.emailEnabled);
    let emailAttempted = false;
    let emailDelivered = false;
    let emailSimulated = false;

    if (emailAllowed) {
      const userRes = await query<{ email: string }>(
        'SELECT email FROM users WHERE id = $1 LIMIT 1',
        [event.recipientUserId]
      );
      const recipientEmail = userRes.rows[0]?.email;
      if (recipientEmail) {
        emailAttempted = true;
        const emailResult = await sendNotificationEmail({
          to: recipientEmail,
          category: spec.emailCategory,
          subject: spec.emailSubject,
          title: spec.title,
          body: spec.message,
          actionPath: spec.actionPath,
        });
        emailDelivered = emailResult.delivered;
        emailSimulated = emailResult.simulated;
      }
    }

    await markEventProcessed(event.eventId);

    return {
      status: 'PROCESSED',
      eventId: event.eventId,
      eventType: event.eventType,
      notificationId,
      inAppSkipped: !inAppAllowed,
      emailAttempted,
      emailDelivered,
      emailSimulated,
    };
  } catch (err) {
    await markEventFailed(event.eventId, err).catch(() => {
      // Preserve original error for SQS retry handling.
    });
    throw err;
  }
}
