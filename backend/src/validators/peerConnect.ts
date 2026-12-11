import { z } from 'zod';

export function isValidIanaTimezone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export const knowledgeLevelSchema = z.enum([
  'Beginner',
  'Intermediate',
  'Advanced',
]);

export const availabilitySlotSchema = z
  .object({
    dayOfWeek: z.coerce
      .number()
      .int('dayOfWeek must be an integer between 0 and 6.')
      .min(0, 'dayOfWeek must be between 0 (Sun) and 6 (Sat).')
      .max(6, 'dayOfWeek must be between 0 (Sun) and 6 (Sat).'),
    startMinute: z.coerce
      .number()
      .int('startMinute must be an integer.')
      .min(0, 'startMinute must be >= 0.')
      .max(1439, 'startMinute must be <= 1439.'),
    endMinute: z.coerce
      .number()
      .int('endMinute must be an integer.')
      .min(1, 'endMinute must be >= 1.')
      .max(1440, 'endMinute must be <= 1440.'),
    timezone: z
      .string()
      .trim()
      .min(1, 'timezone is required.')
      .max(100, 'timezone must not exceed 100 characters.')
      .refine(isValidIanaTimezone, {
        message: 'Invalid IANA timezone identifier.',
      }),
  })
  .refine((slot) => slot.startMinute < slot.endMinute, {
    message: 'startMinute must be strictly less than endMinute.',
    path: ['endMinute'],
  });

export const teachTopicEntrySchema = z.object({
  subjectId: z.string().trim().min(1).max(120).optional(),
  subjectCode: z.string().trim().min(1).max(40).optional(),
  subjectName: z.string().trim().min(1, 'subjectName is required.').max(150),
  topicIds: z.array(z.string().trim().min(1).max(150)).max(30).optional().default([]),
  topics: z.array(z.string().trim().min(1).max(120)).max(30).optional().default([]),
  relatedTopics: z
    .array(z.string().trim().min(1).max(120))
    .max(30)
    .optional()
    .default([]),
  maxTeachLevel: knowledgeLevelSchema.optional(),
  goals: z.array(z.string().trim().min(1).max(80)).max(15).optional().default([]),
});

export const structuredLearnTopicSchema = z.object({
  subjectId: z.string().trim().min(1).max(120).optional(),
  subjectCode: z.string().trim().min(1).max(40).optional(),
  subjectName: z.string().trim().min(1, 'subjectName is required.').max(150),
  topicIds: z.array(z.string().trim().min(1).max(150)).max(30).optional().default([]),
  topics: z.array(z.string().trim().min(1).max(120)).max(30).optional().default([]),
  maxTeachLevel: knowledgeLevelSchema.optional(),
  goals: z.array(z.string().trim().min(1).max(80)).max(15).optional().default([]),
});

export const upsertPeerProfileSchema = z.object({
  discoverable: z.boolean().optional().default(true),
  isAvailable: z.boolean().optional().default(true),
  learningIntro: z.string().trim().max(1000).optional().default(''),
  hourlyNote: z.string().trim().max(500).optional(),
  teachTopics: z.array(teachTopicEntrySchema).max(30).optional().default([]),
  learnTopics: z
    .array(z.string().trim().min(1).max(120))
    .max(50)
    .optional()
    .default([]),
  learnTopicsStructured: z
    .array(structuredLearnTopicSchema)
    .max(30)
    .optional(),
  subjects: z.array(z.string().trim().min(1).max(150)).max(30).optional(),
  currentKnowledgeLevel: knowledgeLevelSchema.optional().default('Intermediate'),
  preferredLearningMethods: z
    .array(z.string().trim().min(1).max(80))
    .max(20)
    .optional()
    .default([]),
  languages: z
    .array(z.string().trim().min(1).max(60))
    .max(15)
    .optional()
    .default(['English']),
  preferredFormats: z
    .array(z.string().trim().min(1).max(60))
    .max(10)
    .optional()
    .default(['Online']),
  availabilitySlots: z
    .array(availabilitySlotSchema)
    .max(50)
    .optional()
    .default([]),
  maxActiveCollaborations: z.coerce
    .number()
    .int('maxActiveCollaborations must be an integer.')
    .min(1, 'maxActiveCollaborations must be at least 1.')
    .max(50, 'maxActiveCollaborations must not exceed 50.')
    .nullable()
    .optional(),
});

export const createBlockSchema = z
  .object({
    blockedUserId: z.string().trim().min(1).max(120).optional(),
    candidateId: z.string().trim().min(1).max(120).optional(),
    reason: z.string().trim().max(500).optional().default(''),
  })
  .refine((data) => Boolean(data.blockedUserId || data.candidateId), {
    message: 'blockedUserId (or candidateId) is required.',
    path: ['blockedUserId'],
  })
  .transform((data) => ({
    blockedUserId: (data.blockedUserId ?? data.candidateId)!,
    reason: data.reason,
  }));

export const blockedUserIdParamSchema = z.object({
  blockedUserId: z.string().trim().min(1, 'blockedUserId is required.'),
});

export const createPeerRequestSchema = z
  .object({
    subjectId: z.string().trim().min(1).max(120).optional().nullable(),
    subjectName: z.string().trim().max(150).optional().default(''),
    subjectCode: z.string().trim().max(40).optional().nullable(),
    topicIds: z.array(z.string().trim().min(1).max(150)).max(30).optional().default([]),
    selectedTopics: z
      .array(z.string().trim().min(1).max(120))
      .max(30)
      .optional()
      .default([]),
    learningGoal: z.string().trim().min(1, 'learningGoal is required.').max(80),
    knowledgeLevel: knowledgeLevelSchema,
    preferredMethods: z
      .array(z.string().trim().min(1).max(80))
      .max(20)
      .optional()
      .default([]),
    preferredLanguage: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .optional()
      .default('English'),
    learningFormat: z
      .string()
      .trim()
      .min(1, 'learningFormat is required.')
      .max(60),
    mandatoryFormat: z.boolean().optional().default(true),
    sessionDurationMinutes: z.coerce
      .number()
      .int('sessionDurationMinutes must be an integer.')
      .min(15, 'sessionDurationMinutes must be at least 15.')
      .max(240, 'sessionDurationMinutes must not exceed 240.'),
    availabilityPreferences: z
      .array(availabilitySlotSchema)
      .max(50)
      .optional(),
    description: z.string().trim().max(1000).optional().default(''),
    confirmed: z.boolean().optional(),
    maxCollaborations: z.coerce
      .number()
      .int('maxCollaborations must be an integer.')
      .min(1)
      .max(50)
      .nullable()
      .optional(),
  })
  .refine((data) => Boolean(data.subjectId?.trim() || data.subjectName.trim()), {
    message: 'Either subjectId or subjectName is required.',
    path: ['subjectName'],
  });

export const requestIdParamSchema = z.object({
  requestId: z.string().trim().min(1, 'requestId is required.'),
});

export const updatePeerRequestStatusSchema = z.object({
  status: z.enum(['CLOSED', 'CANCELLED']),
});

export const studentIdParamSchema = z.object({
  studentId: z.string().trim().min(1, 'studentId is required.'),
});

export const createPeerMatchSchema = z
  .object({
    learningRequestId: z.string().trim().min(1).max(120).optional(),
    opportunityId: z.string().trim().min(1).max(120).optional(),
    targetOpportunityId: z.string().trim().min(1).max(120).optional(),
    candidateId: z.string().trim().min(1, 'candidateId is required.').max(120),
    note: z.string().trim().max(1000).optional().default(''),
  })
  .refine(
    (data) =>
      Boolean(data.learningRequestId?.trim() || data.opportunityId?.trim()),
    {
      message: 'Either learningRequestId or opportunityId is required.',
      path: ['opportunityId'],
    }
  );

export const matchIdParamSchema = z.object({
  id: z.string().trim().min(1, 'Match id is required.'),
});

export const respondPeerMatchSchema = z.object({
  action: z.enum(['Accept', 'Decline', 'Cancel']),
});
