import { z } from 'zod';

export {
  createGroupSchema,
  createJoinRequestSchema,
  deleteGroupQuerySchema,
  groupIdParamSchema,
  groupJoinPolicySchema,
  groupScopeSchema,
  groupStatusFilterSchema,
  groupStatusSchema,
  joinRequestParamsSchema,
  listGroupsQuerySchema,
  reviewJoinRequestSchema,
  updateGroupSchema,
} from './groups';

export const listTutorsQuerySchema = z.object({
  subject: z.string().trim().optional(),
  branch: z.string().trim().optional(),
  available: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

export const upsertTutorProfileSchema = z.object({
  subjects: z.array(z.string().trim().min(1).max(120)).min(1, 'At least one subject is required.').max(20),
  expertise: z.array(z.string().trim().min(1).max(120)).max(20).optional().default([]),
  availability: z.array(z.string().trim().min(1).max(120)).max(20).optional().default([]),
  hourlyNote: z.string().trim().max(500).optional().default(''),
  isAvailable: z.boolean().optional().default(true),
});

export const createTutorRequestSchema = z.object({
  tutorId: z.string().trim().min(1, 'tutorId is required.'),
  subject: z.string().trim().min(1, 'subject is required.').max(150),
  topic: z.string().trim().min(1, 'topic is required.').max(300),
  preferredTime: z.string().trim().max(200).optional().default('Flexible'),
  note: z.string().trim().max(1000).optional().default(''),
});

export const tutorRequestIdParamSchema = z.object({
  requestId: z.string().trim().min(1, 'requestId is required.'),
});

export const respondTutorRequestSchema = z.object({
  status: z.enum(['Accepted', 'Declined', 'Completed', 'Cancelled']),
});

export const matchIdParamSchema = z.object({
  matchId: z.string().trim().min(1, 'matchId is required.'),
});

export const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  isRead: z.enum(['all', 'true', 'false']).optional(),
  unreadOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  type: z.string().trim().min(1).max(100).optional(),
});

export const notificationIdParamSchema = z.object({
  id: z.string().trim().min(1, 'Notification id is required.').max(128),
});

export const updateNotificationPreferencesSchema = z
  .object({
    peerMatchingEnabled: z.boolean().optional(),
    studyGroupsEnabled: z.boolean().optional(),
    tutoringEnabled: z.boolean().optional(),
    resourcesEnabled: z.boolean().optional(),
    emailEnabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.peerMatchingEnabled !== undefined ||
      value.studyGroupsEnabled !== undefined ||
      value.tutoringEnabled !== undefined ||
      value.resourcesEnabled !== undefined ||
      value.emailEnabled !== undefined,
    { message: 'At least one notification preference field must be provided.' }
  );

export type UpdateNotificationPreferencesInput = z.infer<
  typeof updateNotificationPreferencesSchema
>;
