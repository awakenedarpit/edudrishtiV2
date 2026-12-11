import { z } from 'zod';

export const fileCategorySchema = z.enum([
  'pyqs',
  'study-resources',
  'notes-pool',
  'group-attachments',
  'collaborations',
]);

export const fileCategoryFilterSchema = z.enum([
  'pyqs',
  'study-resources',
  'notes-pool',
  'group-attachments',
  'collaborations',
  'PYQ',
  'STUDY_RESOURCE',
  'NOTES_POOL',
  'GROUP_FILE',
  'COLLAB_FILE',
]);

export const approvalStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);

export const examTypeSchema = z.enum([
  'Mid-Semester',
  'End-Semester',
  'Supplementary',
  'Quiz',
]);

export const resourceTypeSchema = z.enum([
  'Notes',
  'PDF Guide',
  'Lab Manual',
  'Question Bank',
]);

export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

export const requestUploadUrlSchema = z
  .object({
    category: fileCategorySchema,
    fileName: z.string().trim().min(1, 'fileName is required.').max(255),
    contentType: z.string().trim().min(1, 'contentType is required.').max(150),
    fileSizeBytes: z.coerce
      .number()
      .int()
      .min(1, 'fileSizeBytes must be positive.')
      .max(MAX_FILE_SIZE_BYTES, `File size must not exceed ${MAX_FILE_SIZE_BYTES} bytes (25 MB).`)
      .optional(),
    checksumSha256: z.string().trim().max(128).optional(),
    academicYear: z.string().trim().max(32).optional(),
    branch: z.string().trim().max(100).optional(),
    semester: z.coerce.number().int().min(1).max(12).optional(),
    subjectId: z.string().trim().optional(),
    subjectName: z.string().trim().max(150).optional(),
    subjectCode: z.string().trim().max(40).optional(),
    examType: examTypeSchema.optional(),
    groupId: z.string().trim().optional(),
    collaborationId: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.category === 'group-attachments' && !data.groupId?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['groupId'],
        message: 'groupId is required when category is group-attachments.',
      });
    }
    if (data.category === 'collaborations' && !data.collaborationId?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['collaborationId'],
        message: 'collaborationId is required when category is collaborations.',
      });
    }
  });

export const confirmUploadSchema = z
  .object({
    intentId: z.string().trim().min(1).optional(),
    documentId: z.string().trim().min(1).optional(),
    objectKey: z.string().trim().min(1).optional(),
    checksumSha256: z.string().trim().max(128).optional(),
    approvalStatus: z.enum(['PENDING', 'APPROVED']).optional(),
    title: z.string().trim().min(1).max(250).optional(),
    description: z.string().trim().max(2000).optional(),
    summary: z.string().trim().max(2000).optional(),
    academicYear: z.string().trim().max(32).optional(),
    branch: z.string().trim().max(100).optional(),
    branchId: z.string().trim().optional(),
    semester: z.coerce.number().int().min(1).max(12).optional(),
    semesterId: z.string().trim().optional(),
    subject: z.string().trim().max(150).optional(),
    subjectId: z.string().trim().optional(),
    subjectCode: z.string().trim().max(40).optional(),
    examType: examTypeSchema.optional(),
    resourceType: resourceTypeSchema.optional(),
    tags: z.array(z.string().trim().max(60)).max(20).optional(),
    groupId: z.string().trim().optional(),
    collaborationId: z.string().trim().optional(),
  })
  .refine(
    (data) => Boolean(data.intentId || data.documentId || data.objectKey),
    {
      message: 'intentId or objectKey is required.',
      path: ['intentId'],
    }
  );

export const listFilesQuerySchema = z.object({
  category: fileCategoryFilterSchema.optional(),
  groupId: z.string().trim().min(1).optional(),
  collaborationId: z.string().trim().min(1).optional(),
  uploadedBy: z.string().trim().min(1).optional(),
  branch: z.string().trim().min(1).optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  subject: z.string().trim().min(1).optional(),
  subjectId: z.string().trim().min(1).optional(),
  subjectCode: z.string().trim().min(1).optional(),
  academicYear: z.string().trim().min(1).optional(),
  approvalStatus: approvalStatusSchema.optional(),
  search: z.string().trim().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const updateFileApprovalSchema = z.object({
  approvalStatus: z.enum(['APPROVED', 'REJECTED']),
});

export const cleanupAbandonedSchema = z.object({
  maxRows: z.coerce.number().int().min(1).max(500).default(100),
});

export const fileIdParamSchema = z.object({
  id: z.string().trim().min(1, 'File id is required.'),
});

export const vaultUploadUrlSchema = z.object({
  fileName: z.string().trim().min(1, 'fileName is required.').max(255),
  contentType: z.string().trim().min(1).default('application/pdf'),
  fileSizeBytes: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_FILE_SIZE_BYTES)
    .optional(),
  branch: z.string().trim().max(100).optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  academicYear: z.string().trim().max(32).optional(),
});

export const listPyqsQuerySchema = z.object({
  year: z.string().trim().optional(),
  academicYear: z.string().trim().optional(),
  branch: z.string().trim().optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  subject: z.string().trim().optional(),
  examType: examTypeSchema.optional(),
  search: z.string().trim().optional(),
});

export const createPyqSchema = z.object({
  title: z.string().trim().min(1, 'Title is required.').max(250),
  academicYear: z.string().trim().min(1, 'Academic year is required.').max(32),
  branch: z.string().trim().min(1, 'Branch is required.').max(100),
  branchId: z.string().trim().optional(),
  semester: z.coerce.number().int().min(1).max(12),
  semesterId: z.string().trim().optional(),
  subject: z.string().trim().min(1, 'Subject is required.').max(150),
  subjectId: z.string().trim().optional(),
  subjectCode: z.string().trim().min(1, 'Subject code is required.').max(40),
  examType: examTypeSchema,
  s3Key: z.string().trim().min(1).optional(),
  objectKey: z.string().trim().min(1).optional(),
  documentId: z.string().trim().min(1).optional(),
  fileName: z.string().trim().min(1, 'fileName is required.').max(255),
  fileSizeBytes: z.coerce.number().int().min(0).max(MAX_FILE_SIZE_BYTES).optional().default(0),
});

export const updatePyqSchema = z.object({
  title: z.string().trim().min(1).max(250).optional(),
  academicYear: z.string().trim().min(1).max(32).optional(),
  branch: z.string().trim().min(1).max(100).optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  subject: z.string().trim().min(1).max(150).optional(),
  subjectCode: z.string().trim().min(1).max(40).optional(),
  examType: examTypeSchema.optional(),
  approvalStatus: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
});

export const listResourcesQuerySchema = z.object({
  branch: z.string().trim().optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  subject: z.string().trim().optional(),
  resourceType: resourceTypeSchema.optional(),
  search: z.string().trim().optional(),
});

export const createResourceSchema = z.object({
  title: z.string().trim().min(1, 'Title is required.').max(250),
  description: z.string().trim().max(2000).optional().default(''),
  resourceType: resourceTypeSchema,
  branch: z.string().trim().min(1, 'Branch is required.').max(100),
  branchId: z.string().trim().optional(),
  semester: z.coerce.number().int().min(1).max(12),
  subject: z.string().trim().min(1, 'Subject is required.').max(150),
  subjectId: z.string().trim().optional(),
  subjectCode: z.string().trim().min(1, 'Subject code is required.').max(40),
  s3Key: z.string().trim().min(1).optional(),
  objectKey: z.string().trim().min(1).optional(),
  documentId: z.string().trim().min(1).optional(),
  fileName: z.string().trim().min(1, 'fileName is required.').max(255),
  fileSizeBytes: z.coerce.number().int().min(0).max(MAX_FILE_SIZE_BYTES).optional().default(0),
});

export const updateResourceSchema = z.object({
  title: z.string().trim().min(1).max(250).optional(),
  description: z.string().trim().max(2000).optional(),
  resourceType: resourceTypeSchema.optional(),
  branch: z.string().trim().min(1).max(100).optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  subject: z.string().trim().min(1).max(150).optional(),
  subjectCode: z.string().trim().min(1).max(40).optional(),
  approvalStatus: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
});

export const listNotesQuerySchema = z.object({
  branch: z.string().trim().optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  subject: z.string().trim().optional(),
  tag: z.string().trim().optional(),
  search: z.string().trim().optional(),
});

export const createNoteSchema = z.object({
  title: z.string().trim().min(1, 'Title is required.').max(250),
  summary: z.string().trim().max(2000).optional().default(''),
  branch: z.string().trim().min(1, 'Branch is required.').max(100),
  semester: z.coerce.number().int().min(1).max(12),
  subject: z.string().trim().min(1, 'Subject is required.').max(150),
  subjectId: z.string().trim().optional(),
  subjectCode: z.string().trim().min(1, 'Subject code is required.').max(40),
  tags: z.array(z.string().trim().max(60)).max(20).optional().default([]),
  s3Key: z.string().trim().min(1).optional(),
  objectKey: z.string().trim().min(1).optional(),
  documentId: z.string().trim().min(1).optional(),
  fileName: z.string().trim().min(1, 'fileName is required.').max(255),
  fileSizeBytes: z.coerce.number().int().min(0).max(MAX_FILE_SIZE_BYTES).optional().default(0),
});
