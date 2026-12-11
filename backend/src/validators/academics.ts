import { z } from 'zod';

export const idParamSchema = z.object({
  id: z.string().trim().min(1, 'Resource id is required.'),
});

export const createAcademicYearSchema = z.object({
  label: z.string().trim().min(1, 'Academic year label is required.').max(32),
  isCurrent: z.boolean().optional().default(false),
  isActive: z.boolean().optional().default(true),
});

export const updateAcademicYearSchema = z.object({
  label: z.string().trim().min(1).max(32).optional(),
  isCurrent: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const createBranchSchema = z.object({
  code: z.string().trim().min(1, 'Branch code is required.').max(40),
  name: z.string().trim().min(1, 'Branch name is required.').max(150),
  departmentHead: z.string().trim().max(150).optional(),
  isActive: z.boolean().optional().default(true),
});

export const updateBranchSchema = z.object({
  code: z.string().trim().min(1).max(40).optional(),
  name: z.string().trim().min(1).max(150).optional(),
  departmentHead: z.string().trim().max(150).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const createSemesterSchema = z.object({
  number: z.coerce.number().int().min(1).max(12),
  label: z.string().trim().min(1).max(60).optional(),
  academicYear: z.string().trim().min(1).max(32).optional().default('2025-26'),
  isAvailable: z.boolean().optional().default(true),
});

export const updateSemesterSchema = z.object({
  number: z.coerce.number().int().min(1).max(12).optional(),
  label: z.string().trim().min(1).max(60).optional(),
  academicYear: z.string().trim().min(1).max(32).optional(),
  isAvailable: z.boolean().optional(),
});

export const listSubjectsQuerySchema = z.object({
  branchId: z.string().trim().optional(),
  semesterNumber: z.coerce.number().int().min(1).max(12).optional(),
  search: z.string().trim().optional(),
});

export const createSubjectSchema = z.object({
  code: z.string().trim().min(1, 'Subject code is required.').max(40),
  name: z.string().trim().min(1, 'Subject name is required.').max(150),
  branchId: z.string().trim().min(1, 'branchId is required.'),
  semesterId: z.string().trim().optional(),
  semesterNumber: z.coerce.number().int().min(1).max(12),
  credits: z.coerce.number().int().min(1).max(20).optional().default(4),
  description: z.string().trim().max(1000).optional().default(''),
});

export const updateSubjectSchema = z.object({
  code: z.string().trim().min(1).max(40).optional(),
  name: z.string().trim().min(1).max(150).optional(),
  branchId: z.string().trim().min(1).optional(),
  semesterId: z.string().trim().optional(),
  semesterNumber: z.coerce.number().int().min(1).max(12).optional(),
  credits: z.coerce.number().int().min(1).max(20).optional(),
  description: z.string().trim().max(1000).optional(),
});
