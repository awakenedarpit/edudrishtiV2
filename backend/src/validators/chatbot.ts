import { z } from 'zod';

export const sessionIdParamSchema = z.object({
  sessionId: z.string().trim().min(1, 'sessionId is required').max(120),
});

export const createChatSessionSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(140).default('New Study Chat'),
  subjectContext: z.string().trim().max(120).optional().nullable(),
  learningLevel: z.string().trim().max(80).optional().nullable(),
});

export const updateChatSessionSchema = z
  .object({
    title: z.string().trim().min(1, 'Title cannot be empty').max(140).optional(),
    subjectContext: z.string().trim().max(120).optional().nullable(),
    learningLevel: z.string().trim().max(80).optional().nullable(),
  })
  .refine(
    (data) =>
      data.title !== undefined ||
      data.subjectContext !== undefined ||
      data.learningLevel !== undefined,
    { message: 'At least one field must be provided to update the chat session.' }
  );

export const sendChatMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Message content is required')
    .max(4000, 'Message content cannot exceed 4000 characters'),
});
