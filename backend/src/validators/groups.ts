import { z } from 'zod';
import { studyModeSchema } from './auth';

export const groupIdParamSchema = z.object({
  groupId: z.string().trim().min(1, 'groupId is required.'),
});

export const joinRequestParamsSchema = z.object({
  groupId: z.string().trim().min(1, 'groupId is required.'),
  requestId: z.string().trim().min(1, 'requestId is required.'),
});

export const groupMemberParamsSchema = z.object({
  groupId: z.string().trim().min(1, 'groupId is required.'),
  userId: z.string().trim().min(1, 'userId is required.'),
});

export const groupScopeSchema = z.enum(['all', 'created', 'joined', 'my']);
export const groupStatusSchema = z.enum(['ACTIVE', 'ARCHIVED']);
export const groupStatusFilterSchema = z.enum(['ACTIVE', 'ARCHIVED', 'ALL']);
export const groupJoinPolicySchema = z.enum(['OPEN', 'RESTRICTED']);

export const listGroupsQuerySchema = z.object({
  scope: groupScopeSchema.optional(),
  status: groupStatusFilterSchema.optional(),
  joinPolicy: groupJoinPolicySchema.optional(),
  branch: z.string().trim().optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  subject: z.string().trim().optional(),
  studyMode: studyModeSchema.optional(),
  search: z.string().trim().optional(),
});

export const deleteGroupQuerySchema = z.object({
  archive: z
    .enum(['true', 'false', '1', '0'])
    .transform((v) => v === 'true' || v === '1')
    .optional(),
});

export const createGroupSchema = z
  .object({
    name: z.string().trim().min(1, 'Group name is required.').max(160),
    subject: z.string().trim().min(1).max(160).optional(),
    subjectName: z.string().trim().min(1).max(160).optional(),
    subjectId: z.string().trim().min(1).optional(),
    branch: z.string().trim().max(100).optional(),
    semester: z.coerce.number().int().min(1).max(12).optional(),
    description: z.string().trim().max(1500).optional().default(''),
    schedule: z.string().trim().max(200).optional().default('Flexible'),
    studyMode: studyModeSchema.optional().default('Hybrid'),
    locationOrLink: z.string().trim().max(300).optional().default('Campus / Online Link TBD'),
    maxMembers: z.coerce.number().int().min(2).max(100).optional().default(10),
    joinPolicy: groupJoinPolicySchema.optional().default('OPEN'),
    status: groupStatusSchema.optional().default('ACTIVE'),
    tags: z.array(z.string().trim().max(60)).max(20).optional().default([]),
    nextSession: z.string().trim().max(200).optional().default('Upcoming this week'),
  })
  .refine((d) => Boolean(d.subject || d.subjectName || d.subjectId), {
    message: 'subject (or subjectName or subjectId) is required.',
    path: ['subject'],
  });

export const updateGroupSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  subject: z.string().trim().min(1).max(160).optional(),
  subjectName: z.string().trim().min(1).max(160).optional(),
  subjectId: z.string().trim().nullable().optional(),
  branch: z.string().trim().max(100).nullable().optional(),
  semester: z.coerce.number().int().min(1).max(12).nullable().optional(),
  description: z.string().trim().max(1500).optional(),
  schedule: z.string().trim().max(200).optional(),
  studyMode: studyModeSchema.optional(),
  locationOrLink: z.string().trim().max(300).optional(),
  maxMembers: z.coerce.number().int().min(2).max(100).optional(),
  joinPolicy: groupJoinPolicySchema.optional(),
  status: groupStatusSchema.optional(),
  tags: z.array(z.string().trim().max(60)).max(20).optional(),
  nextSession: z.string().trim().max(200).optional(),
});

export const createJoinRequestSchema = z.object({
  message: z.string().trim().max(1000).optional().default(''),
});

export const reviewJoinRequestSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
});
