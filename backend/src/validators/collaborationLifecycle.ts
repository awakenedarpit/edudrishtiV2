import { z } from 'zod';
import { isValidIanaTimezone } from './peerConnect';

const isoTimestampSchema = z
  .string()
  .trim()
  .min(1, 'Timestamp is required.')
  .refine(
    (value) => /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value)),
    { message: 'Must be a valid ISO-8601 date-time string.' }
  );

export const collaborationIdParamSchema = z.object({
  id: z.string().trim().min(1, 'Collaboration id is required.'),
});

export const sessionIdParamSchema = z.object({
  sessionId: z.string().trim().min(1, 'Session id is required.'),
});

export const updateCollaborationStatusSchema = z.object({
  status: z.enum(['Active', 'Paused', 'Completed', 'Cancelled']),
});

export const createCollaborationSessionSchema = z
  .object({
    title: z.string().trim().min(1, 'title is required.').max(150),
    subjectTopic: z.string().trim().max(150).optional().default(''),
    description: z.string().trim().max(1000).optional().default(''),
    startAt: isoTimestampSchema,
    endAt: isoTimestampSchema,
    timezone: z
      .string()
      .trim()
      .min(1, 'timezone is required.')
      .max(100)
      .refine(isValidIanaTimezone, { message: 'Invalid IANA timezone identifier.' }),
    format: z.string().trim().min(1, 'format is required.').max(60),
    locationOrLink: z.string().trim().max(500).optional().default(''),
  })
  .refine((data) => Date.parse(data.endAt) > Date.parse(data.startAt), {
    message: 'endAt must be strictly after startAt.',
    path: ['endAt'],
  });

export const respondSessionSchema = z
  .object({
    action: z.enum(['Confirm', 'Decline', 'Reschedule', 'Cancel', 'Complete']),
    startAt: isoTimestampSchema.optional(),
    endAt: isoTimestampSchema.optional(),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine(isValidIanaTimezone, { message: 'Invalid IANA timezone identifier.' })
      .optional(),
    locationOrLink: z.string().trim().max(500).optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .refine(
    (data) => {
      if (data.startAt && data.endAt) {
        return Date.parse(data.endAt) > Date.parse(data.startAt);
      }
      return true;
    },
    {
      message: 'endAt must be strictly after startAt.',
      path: ['endAt'],
    }
  );

export const createCollaborationFeedbackSchema = z.object({
  rating: z.coerce
    .number()
    .int('rating must be an integer between 1 and 5.')
    .min(1, 'rating must be at least 1.')
    .max(5, 'rating must not exceed 5.'),
  attended: z.boolean().optional().default(true),
  helpfulnessTags: z
    .array(z.string().trim().min(1).max(60))
    .max(15)
    .optional()
    .default([]),
  comment: z.string().trim().max(1000).optional().default(''),
});
