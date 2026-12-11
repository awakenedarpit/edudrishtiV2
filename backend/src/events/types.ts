import { z } from 'zod';

const baseEventFields = {
  eventId: z.string().trim().min(1, 'eventId is required.').max(200),
  source: z.string().trim().min(1).max(120).optional().default('edudrishti.api'),
  occurredAt: z.string().datetime().optional(),
  recipientUserId: z.string().trim().min(1, 'recipientUserId is required.').max(128),
  actorUserId: z.string().trim().min(1).max(128).optional(),
  actorName: z.string().trim().max(160).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
};

export const peerMatchCreatedEventSchema = z.object({
  ...baseEventFields,
  eventType: z.literal('PeerMatchCreated'),
  matchId: z.string().trim().min(1).max(128),
  subject: z.string().trim().max(160).optional(),
  score: z.number().min(0).max(100).optional(),
});

export const peerMatchUpdatedEventSchema = z.object({
  ...baseEventFields,
  eventType: z.literal('PeerMatchUpdated'),
  matchId: z.string().trim().min(1).max(128),
  status: z.string().trim().min(1).max(60),
  subject: z.string().trim().max(160).optional(),
});

export const studyGroupInvitationCreatedEventSchema = z.object({
  ...baseEventFields,
  eventType: z.literal('StudyGroupInvitationCreated'),
  groupId: z.string().trim().min(1).max(128),
  groupName: z.string().trim().min(1).max(200),
  invitationId: z.string().trim().max(128).optional(),
});

export const studyGroupMemberJoinedEventSchema = z.object({
  ...baseEventFields,
  eventType: z.literal('StudyGroupMemberJoined'),
  groupId: z.string().trim().min(1).max(128),
  groupName: z.string().trim().min(1).max(200),
  memberName: z.string().trim().min(1).max(160),
});

export const tutoringRequestCreatedEventSchema = z.object({
  ...baseEventFields,
  eventType: z.literal('TutoringRequestCreated'),
  requestId: z.string().trim().min(1).max(128),
  subject: z.string().trim().min(1).max(160),
  topic: z.string().trim().max(300).optional(),
});

export const resourcePublishedEventSchema = z.object({
  ...baseEventFields,
  eventType: z.literal('ResourcePublished'),
  resourceId: z.string().trim().min(1).max(128),
  title: z.string().trim().min(1).max(240),
  subject: z.string().trim().max(160).optional(),
});

export const accountStatusChangedEventSchema = z.object({
  ...baseEventFields,
  eventType: z.literal('AccountStatusChanged'),
  status: z.string().trim().min(1).max(60),
  reason: z.string().trim().max(500).optional(),
});

export const adminAnnouncementEventSchema = z.object({
  ...baseEventFields,
  eventType: z.literal('AdminAnnouncement'),
  announcementId: z.string().trim().min(1).max(128),
  title: z.string().trim().min(1).max(240),
  message: z.string().trim().min(1).max(2000),
});

export const notificationEventSchema = z.discriminatedUnion('eventType', [
  peerMatchCreatedEventSchema,
  peerMatchUpdatedEventSchema,
  studyGroupInvitationCreatedEventSchema,
  studyGroupMemberJoinedEventSchema,
  tutoringRequestCreatedEventSchema,
  resourcePublishedEventSchema,
  accountStatusChangedEventSchema,
  adminAnnouncementEventSchema,
]);

export type NotificationDomainEvent = z.infer<typeof notificationEventSchema>;
export type NotificationEventName = NotificationDomainEvent['eventType'];

export const ESSENTIAL_EVENT_TYPES: ReadonlySet<NotificationEventName> = new Set([
  'AccountStatusChanged',
  'AdminAnnouncement',
]);

export function isEssentialEventType(eventType: NotificationEventName): boolean {
  return ESSENTIAL_EVENT_TYPES.has(eventType);
}

export function parseNotificationEvent(input: unknown): NotificationDomainEvent {
  return notificationEventSchema.parse(input);
}
