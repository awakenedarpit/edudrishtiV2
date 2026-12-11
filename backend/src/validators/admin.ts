import { z } from 'zod';

export const adminPermissionSchema = z.enum([
  'manage_students',
  'manage_admins',
  'manage_pyqs',
  'manage_resources',
  'manage_academics',
  'view_audit_logs',
]);

export const rawStatusSchema = z
  .enum(['ACTIVE', 'INACTIVE', 'Active', 'Inactive'])
  .transform((val): 'ACTIVE' | 'INACTIVE' =>
    val.toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE'
  );

export const userStatusValueSchema = z
  .enum([
    'ACTIVE',
    'INACTIVE',
    'DEACTIVATED',
    'Active',
    'Inactive',
    'Deactivated',
  ])
  .transform((val): 'ACTIVE' | 'INACTIVE' =>
    val.toUpperCase() === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE'
  );

export const userParamIdSchema = z.object({
  id: z.string().trim().min(1, 'User id is required.'),
});

export const userIdParamSchema = z.object({
  userId: z.string().trim().min(1, 'userId is required.'),
});

export const listUsersQuerySchema = z.object({
  role: z.enum(['STUDENT', 'ADMIN', 'SUPER_ADMIN']).optional(),
  status: userStatusValueSchema.optional(),
  search: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const createUserSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required.').max(150),
    email: z.string().trim().email('Valid email is required.'),
    memberId: z.string().trim().min(1).max(64).optional(),
    studentId: z.string().trim().min(1).max(64).optional(),
    adminId: z.string().trim().min(1).max(64).optional(),
    role: z.enum(['STUDENT', 'ADMIN', 'SUPER_ADMIN']).optional().default('STUDENT'),
    branch: z.string().trim().min(1).max(100).optional(),
    semester: z.coerce.number().int().min(1).max(12).optional(),
    academicYear: z.string().trim().min(1).max(32).optional(),
    permissions: z.array(adminPermissionSchema).optional(),
    status: userStatusValueSchema.optional(),
    tempPassword: z.string().min(1).optional(),
    temporaryPassword: z.string().min(1).optional(),
  })
  .superRefine((d, ctx) => {
    if (!d.memberId && !d.studentId && !d.adminId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['memberId'],
        message: 'memberId (or studentId/adminId) is required.',
      });
    }
    if (d.role === 'STUDENT') {
      if (!d.branch) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['branch'],
          message: 'Branch is required for student accounts.',
        });
      }
      if (d.semester === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['semester'],
          message: 'Semester is required for student accounts.',
        });
      }
    }
  });

export const updateUserStatusSchema = z.object({
  status: userStatusValueSchema,
});

export const listStudentsQuerySchema = z.object({
  branch: z.string().trim().optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  status: rawStatusSchema.optional(),
  search: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export const createStudentSchema = z
  .object({
    name: z.string().trim().min(1, 'Student name is required.').max(150),
    email: z.string().trim().email('Valid student email is required.'),
    memberId: z.string().trim().min(1).max(64).optional(),
    studentId: z.string().trim().min(1).max(64).optional(),
    branch: z.string().trim().min(1, 'Branch is required.').max(100),
    semester: z.coerce.number().int().min(1).max(12),
    academicYear: z.string().trim().min(1).max(32).optional(),
    status: rawStatusSchema.optional(),
    tempPassword: z.string().min(1).optional(),
    temporaryPassword: z.string().min(1).optional(),
    role: z.string().optional(),
  })
  .refine((d) => Boolean(d.memberId || d.studentId), {
    message: 'memberId (or studentId) is required.',
    path: ['memberId'],
  });

export const updateStudentSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  branch: z.string().trim().min(1).max(100).optional(),
  semester: z.coerce.number().int().min(1).max(12).optional(),
  academicYear: z.string().trim().min(1).max(32).optional(),
  status: rawStatusSchema.optional(),
  role: z.string().optional(),
});

export const createAdminSchema = z
  .object({
    name: z.string().trim().min(1, 'Admin name is required.').max(150),
    email: z.string().trim().email('Valid admin email is required.'),
    memberId: z.string().trim().min(1).max(64).optional(),
    adminId: z.string().trim().min(1).max(64).optional(),
    role: z.enum(['ADMIN', 'SUPER_ADMIN']).optional(),
    permissions: z.array(adminPermissionSchema).optional(),
    status: rawStatusSchema.optional(),
    tempPassword: z.string().min(1).optional(),
    temporaryPassword: z.string().min(1).optional(),
  })
  .refine((d) => Boolean(d.memberId || d.adminId), {
    message: 'memberId (or adminId) is required.',
    path: ['memberId'],
  });

export const updateAdminSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  role: z.enum(['ADMIN', 'SUPER_ADMIN']).optional(),
  permissions: z.array(adminPermissionSchema).optional(),
  status: rawStatusSchema.optional(),
});

export const auditLogsQuerySchema = z.object({
  category: z.string().trim().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
