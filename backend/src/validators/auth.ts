import { z } from 'zod';

export const portalSchema = z.enum(['super_admin', 'admin', 'student']);

export const studyModeSchema = z.enum(['Online', 'In-Person', 'Hybrid']);

export const localLoginSchema = z
  .object({
    portal: portalSchema.optional(),
    identifier: z.string().trim().min(1).optional(),
    email: z.string().trim().min(1).optional(),
    username: z.string().trim().min(1).optional(),
    password: z.string().min(1, 'Password is required.'),
  })
  .refine(
    (data) => Boolean(data.identifier || data.email || data.username),
    {
      message: 'identifier (email or memberId) is required.',
      path: ['identifier'],
    }
  );

export const completeNewPasswordSchema = z
  .object({
    challengeToken: z.string().trim().min(1).optional(),
    session: z.string().trim().min(1).optional(),
    newPassword: z.string().min(1, 'newPassword is required.'),
    portal: portalSchema.optional(),
  })
  .refine((data) => Boolean(data.challengeToken || data.session), {
    message: 'challengeToken is required.',
    path: ['challengeToken'],
  });

export const changePasswordSchema = z
  .object({
    oldPassword: z.string().min(1).optional(),
    currentPassword: z.string().min(1).optional(),
    newPassword: z.string().min(1, 'newPassword is required.'),
  })
  .refine((data) => Boolean(data.oldPassword || data.currentPassword), {
    message: 'oldPassword or currentPassword is required.',
    path: ['oldPassword'],
  });

export const meQuerySchema = z.object({
  portal: portalSchema.optional(),
});

export const RESTRICTED_PROFILE_FIELDS = [
  'role',
  'permissions',
  'status',
  'branch',
  'semester',
  'academicYear',
  'memberId',
  'studentId',
  'adminId',
  'userId',
  'id',
  'email',
  'passwordHash',
  'password_hash',
  'mustChangePassword',
  'must_change_password',
  'cognitoSub',
  'cognito_sub',
  'createdBy',
] as const;

export const profileUpdateSchema = z
  .object({
    bio: z.string().max(1000).optional(),
    studyMode: studyModeSchema.optional(),
    availabilitySlots: z.array(z.string().trim().max(100)).max(40).optional(),
    subjects: z.array(z.string().trim().max(120)).max(30).optional(),
    skills: z.array(z.string().trim().max(120)).max(30).optional(),
    studyPreferences: z.array(z.string().trim().max(120)).max(30).optional(),
    isTutor: z.boolean().optional(),
    notificationsEnabled: z.boolean().optional(),
    emailDigestEnabled: z.boolean().optional(),
  })
  .passthrough();
