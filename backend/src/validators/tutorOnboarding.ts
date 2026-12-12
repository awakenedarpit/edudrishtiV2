import { z } from 'zod';

export const assessmentIdParamSchema = z.object({
  assessmentId: z.string().trim().min(1, 'assessmentId is required').max(120),
});

export const applicationIdParamSchema = z.object({
  applicationId: z.string().trim().min(1, 'applicationId is required').max(120),
});

export const tutorSubjectInputSchema = z.object({
  subjectId: z.string().trim().max(120).optional().nullable(),
  subjectName: z.string().trim().min(1, 'Subject name is required').max(120),
  topics: z
    .array(z.string().trim().min(1).max(120))
    .min(1, 'At least one topic is required for each subject')
    .max(20),
  academicLevel: z.string().trim().min(1).max(80).optional().default('Undergraduate'),
});

export const upsertTutorPreferencesSchema = z
  .object({
    qualification: z.string().trim().min(1, 'Qualification is required').max(200),
    experience: z.string().trim().max(1000).optional(),
    experienceSummary: z.string().trim().max(1000).optional(),
    academicLevels: z
      .array(z.string().trim().min(1).max(80))
      .min(1, 'Select at least one academic level')
      .max(10),
    preferredLanguages: z
      .array(z.string().trim().min(1).max(60))
      .min(1, 'Select at least one preferred language')
      .max(10),
    tutoringMode: z.enum(['INDIVIDUAL', 'GROUP', 'BOTH']).default('BOTH'),
    bio: z.string().trim().max(2000).optional().default(''),
    subjects: z
      .array(tutorSubjectInputSchema)
      .min(1, 'Select at least one subject to teach')
      .max(15),
  })
  .refine(
    (data) =>
      Boolean((data.experience ?? data.experienceSummary ?? '').trim().length > 0),
    {
      message: 'Experience summary is required.',
      path: ['experience'],
    }
  );

export const generateAssessmentSchema = z.object({
  subjectId: z.string().trim().max(120).optional().nullable(),
  subjectName: z.string().trim().min(1, 'Subject name is required').max(120),
  topics: z
    .array(z.string().trim().min(1).max(120))
    .min(1, 'At least one topic is required')
    .max(20),
  academicLevel: z.string().trim().min(1, 'Academic level is required').max(80),
  questionCount: z.coerce.number().int().min(5).max(10).default(5),
});

export const submitAssessmentSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().trim().min(1, 'questionId is required').max(120),
        selectedOptionIndex: z.coerce.number().int().min(0).max(10),
      })
    )
    .min(1, 'At least one answer is required')
    .max(20),
  applicantNotes: z.string().trim().max(2000).optional(),
});

export const listAdminApplicationsQuerySchema = z.object({
  status: z
    .enum(['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'RETAKE_REQUIRED'])
    .optional(),
});

export const reviewApplicationSchema = z
  .object({
    status: z.enum(['APPROVED', 'REJECTED', 'RETAKE_REQUIRED']).optional(),
    decision: z.enum(['APPROVED', 'REJECTED', 'RETAKE_REQUIRED']).optional(),
    adminNotes: z.string().trim().max(2000).optional().nullable(),
    verifiedQualificationNotes: z.string().trim().max(2000).optional().nullable(),
  })
  .refine((data) => Boolean(data.status || data.decision), {
    message: 'Review status (APPROVED, REJECTED, or RETAKE_REQUIRED) is required.',
    path: ['status'],
  });
