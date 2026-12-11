import { z } from 'zod';
import { availabilitySlotSchema, knowledgeLevelSchema } from './peerConnect';

const isoTimestampSchema = z
  .string()
  .trim()
  .min(1, 'Timestamp is required.')
  .refine(
    (value) => /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value)),
    { message: 'Must be a valid ISO-8601 date-time string.' }
  );

export const opportunityTypeSchema = z.enum([
  'LOOKING_TO_LEARN',
  'AVAILABLE_TO_TEACH',
  'MUTUAL_LEARNING',
]);

export const opportunityStatusSchema = z.enum([
  'DRAFT',
  'ACTIVE',
  'PAUSED',
  'FULFILLED',
  'EXPIRED',
  'CANCELLED',
]);

export const mutableOpportunityStatusSchema = z.enum([
  'DRAFT',
  'ACTIVE',
  'PAUSED',
  'CANCELLED',
]);

export const listSubjectTopicsQuerySchema = z.object({
  subjectId: z.string().trim().min(1).max(120).optional(),
});

export const opportunityIdParamSchema = z.object({
  id: z.string().trim().min(1, 'Opportunity id is required.').max(120),
});

export const listLearningOpportunitiesQuerySchema = z.object({
  type: opportunityTypeSchema.optional(),
  status: opportunityStatusSchema.optional(),
  mine: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  subjectId: z.string().trim().min(1).max(120).optional(),
  topic: z.string().trim().min(1).max(120).optional(),
  search: z.string().trim().min(1).max(120).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

export const createLearningOpportunitySchema = z
  .object({
    opportunityType: opportunityTypeSchema.optional().default('LOOKING_TO_LEARN'),
    subjectId: z.string().trim().min(1).max(120).nullable().optional(),
    subjectName: z.string().trim().max(150).optional().default(''),
    subjectCode: z.string().trim().max(40).nullable().optional(),
    topicIds: z.array(z.string().trim().min(1).max(150)).max(30).optional().default([]),
    selectedTopics: z.array(z.string().trim().min(1).max(120)).max(30).optional().default([]),
    reverseSubjectId: z.string().trim().min(1).max(120).nullable().optional(),
    reverseSubjectName: z.string().trim().max(150).nullable().optional(),
    reverseSubjectCode: z.string().trim().max(40).nullable().optional(),
    reverseTopicIds: z
      .array(z.string().trim().min(1).max(150))
      .max(30)
      .optional()
      .default([]),
    reverseTopics: z
      .array(z.string().trim().min(1).max(120))
      .max(30)
      .optional()
      .default([]),
    learningGoal: z
      .string()
      .trim()
      .min(1, 'learningGoal is required.')
      .max(80)
      .optional()
      .default('Conceptual understanding'),
    currentKnowledgeLevel: knowledgeLevelSchema.optional().default('Intermediate'),
    expertiseLevel: knowledgeLevelSchema.nullable().optional(),
    teachingCapabilities: z
      .array(z.string().trim().min(1).max(120))
      .max(30)
      .optional()
      .default([]),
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
    learningFormat: z.string().trim().min(1).max(60).optional().default('Online'),
    mandatoryFormat: z.boolean().optional().default(true),
    availabilitySlots: z
      .array(availabilitySlotSchema)
      .max(50)
      .optional()
      .default([]),
    sessionDurationMinutes: z.coerce
      .number()
      .int('sessionDurationMinutes must be an integer.')
      .min(15, 'sessionDurationMinutes must be at least 15.')
      .max(240, 'sessionDurationMinutes must not exceed 240.')
      .optional()
      .default(60),
    description: z.string().trim().max(1500).optional().default(''),
    discoverable: z.boolean().optional().default(true),
    maxCollaborations: z.coerce
      .number()
      .int('maxCollaborations must be an integer.')
      .min(1, 'maxCollaborations must be at least 1.')
      .max(50, 'maxCollaborations must not exceed 50.')
      .nullable()
      .optional(),
    status: z.enum(['DRAFT', 'ACTIVE']).optional(),
    confirmed: z.boolean().optional(),
    expiresAt: isoTimestampSchema.nullable().optional(),
  })
  .refine((data) => Boolean(data.subjectId?.trim() || data.subjectName.trim()), {
    message: 'Either subjectId or subjectName is required.',
    path: ['subjectName'],
  });

export const updateLearningOpportunitySchema = z.object({
  subjectId: z.string().trim().min(1).max(120).nullable().optional(),
  subjectName: z.string().trim().min(1).max(150).optional(),
  subjectCode: z.string().trim().max(40).nullable().optional(),
  topicIds: z.array(z.string().trim().min(1).max(150)).max(30).optional(),
  selectedTopics: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  reverseSubjectId: z.string().trim().min(1).max(120).nullable().optional(),
  reverseSubjectName: z.string().trim().max(150).nullable().optional(),
  reverseSubjectCode: z.string().trim().max(40).nullable().optional(),
  reverseTopicIds: z.array(z.string().trim().min(1).max(150)).max(30).optional(),
  reverseTopics: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  learningGoal: z.string().trim().min(1).max(80).optional(),
  currentKnowledgeLevel: knowledgeLevelSchema.optional(),
  expertiseLevel: knowledgeLevelSchema.nullable().optional(),
  teachingCapabilities: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  preferredLearningMethods: z
    .array(z.string().trim().min(1).max(80))
    .max(20)
    .optional(),
  languages: z.array(z.string().trim().min(1).max(60)).max(15).optional(),
  learningFormat: z.string().trim().min(1).max(60).optional(),
  mandatoryFormat: z.boolean().optional(),
  availabilitySlots: z.array(availabilitySlotSchema).max(50).optional(),
  sessionDurationMinutes: z.coerce
    .number()
    .int('sessionDurationMinutes must be an integer.')
    .min(15)
    .max(240)
    .optional(),
  description: z.string().trim().max(1500).optional(),
  discoverable: z.boolean().optional(),
  maxCollaborations: z.coerce
    .number()
    .int('maxCollaborations must be an integer.')
    .min(1)
    .max(50)
    .nullable()
    .optional(),
  status: mutableOpportunityStatusSchema.optional(),
  confirmed: z.boolean().optional(),
  expiresAt: isoTimestampSchema.nullable().optional(),
});

export const updateLearningOpportunityStatusSchema = z.object({
  status: mutableOpportunityStatusSchema,
  confirmed: z.boolean().optional(),
  expiresAt: isoTimestampSchema.nullable().optional(),
});
