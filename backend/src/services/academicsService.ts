import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { query, withTransaction } from '../db/pool';
import type { AuthenticatedUser } from '../middleware/auth';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../utils/errors';
import { toIsoString, writeAuditLog } from './common';

export interface AcademicYearDto {
  id: string;
  label: string;
  isCurrent: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BranchDto {
  id: string;
  code: string;
  branchCode: string;
  name: string;
  departmentHead?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SemesterDto {
  id: string;
  number: number;
  label: string;
  academicYear: string;
  isAvailable: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SubjectDto {
  id: string;
  code: string;
  name: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  semesterId: string;
  semesterNumber: number;
  credits: number;
  description: string;
  pyqCount?: number;
  resourceCount?: number;
  createdAt: string;
  updatedAt: string;
}

export type AcademicSubjectDto = SubjectDto;

const ACADEMICS_CACHE_TTL_MS = 5 * 60 * 1000;
const ACADEMICS_CACHE_MAX_ENTRIES = 200;

interface AcademicsCacheEntry {
  value: unknown;
  expiresAt: number;
}

const academicsCache = new Map<string, AcademicsCacheEntry>();

function getAcademicsCached<T>(key: string): T[] | undefined {
  const entry = academicsCache.get(key);
  if (!entry) return undefined;
  if (Date.now() >= entry.expiresAt) {
    academicsCache.delete(key);
    return undefined;
  }
  academicsCache.delete(key);
  academicsCache.set(key, entry);
  return [...(entry.value as T[])];
}

function setAcademicsCached<T>(key: string, value: T[]): void {
  if (academicsCache.has(key)) {
    academicsCache.delete(key);
  } else if (academicsCache.size >= ACADEMICS_CACHE_MAX_ENTRIES) {
    const oldestKey = academicsCache.keys().next().value;
    if (oldestKey !== undefined) {
      academicsCache.delete(oldestKey);
    }
  }
  academicsCache.set(key, {
    value: [...value],
    expiresAt: Date.now() + ACADEMICS_CACHE_TTL_MS,
  });
}

function invalidateAcademicsCache(): void {
  academicsCache.clear();
}

function mapYearRow(row: {
  id: string;
  label: string;
  is_current: boolean;
  is_active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}): AcademicYearDto {
  return {
    id: row.id,
    label: row.label,
    isCurrent: Boolean(row.is_current),
    isActive: Boolean(row.is_active),
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

function mapBranchRow(row: {
  id: string;
  code: string;
  name: string;
  department_head: string | null;
  is_active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}): BranchDto {
  return {
    id: row.id,
    code: row.code,
    branchCode: row.code,
    name: row.name,
    departmentHead: row.department_head ?? undefined,
    isActive: Boolean(row.is_active),
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

function mapSemesterRow(row: {
  id: string;
  number: number;
  label: string;
  academic_year: string;
  is_available: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}): SemesterDto {
  return {
    id: row.id,
    number: row.number,
    label: row.label,
    academicYear: row.academic_year,
    isAvailable: Boolean(row.is_available),
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

function mapSubjectRow(row: {
  id: string;
  code: string;
  name: string;
  branch_id: string;
  branch_code?: string;
  branch_name?: string;
  semester_id: string;
  semester_number: number;
  credits: number;
  description: string | null;
  pyq_count?: string | number;
  resource_count?: string | number;
  created_at: Date | string;
  updated_at: Date | string;
}): SubjectDto {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    branchId: row.branch_id,
    branchCode: row.branch_code ?? '',
    branchName: row.branch_name ?? '',
    semesterId: row.semester_id,
    semesterNumber: row.semester_number,
    credits: row.credits,
    description: row.description ?? '',
    ...(row.pyq_count !== undefined ? { pyqCount: Number(row.pyq_count) } : {}),
    ...(row.resource_count !== undefined
      ? { resourceCount: Number(row.resource_count) }
      : {}),
    createdAt: toIsoString(row.created_at) ?? new Date().toISOString(),
    updatedAt: toIsoString(row.updated_at) ?? new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Academic Years
// ---------------------------------------------------------------------------

export async function listAcademicYears(): Promise<AcademicYearDto[]> {
  const cacheKey = 'academic_years';
  const cached = getAcademicsCached<AcademicYearDto>(cacheKey);
  if (cached) {
    return cached;
  }
  const res = await query<{
    id: string;
    label: string;
    is_current: boolean;
    is_active: boolean;
    created_at: Date | string;
    updated_at: Date | string;
  }>('SELECT id, label, is_current, is_active, created_at, updated_at FROM academic_years ORDER BY label DESC');
  const rows = res.rows.map(mapYearRow);
  setAcademicsCached(cacheKey, rows);
  return rows;
}

export async function createAcademicYear(
  actor: AuthenticatedUser,
  payload: { label: string; isCurrent?: boolean; isActive?: boolean }
): Promise<AcademicYearDto> {
  const id = `ay-${payload.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${randomUUID().slice(0, 6)}`;
  return withTransaction(async (client) => {
    if (payload.isCurrent) {
      await client.query('UPDATE academic_years SET is_current = FALSE WHERE is_current = TRUE');
    }
    const res = await client.query<{
      id: string;
      label: string;
      is_current: boolean;
      is_active: boolean;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `INSERT INTO academic_years (id, label, is_current, is_active)
       VALUES ($1, $2, $3, $4)
       RETURNING id, label, is_current, is_active, created_at, updated_at`,
      [id, payload.label.trim(), Boolean(payload.isCurrent), payload.isActive ?? true]
    );
    const year = mapYearRow(res.rows[0]);
    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Created academic year ${year.label}`,
        target: year.label,
        category: 'academic',
      },
      client
    );
    return year;
  }).then((year) => {
    invalidateAcademicsCache();
    return year;
  });
}

export async function updateAcademicYear(
  actor: AuthenticatedUser,
  id: string,
  payload: { label?: string; isCurrent?: boolean; isActive?: boolean }
): Promise<AcademicYearDto> {
  return withTransaction(async (client) => {
    const existingRes = await client.query<{
      id: string;
      label: string;
      is_current: boolean;
      is_active: boolean;
    }>('SELECT id, label, is_current, is_active FROM academic_years WHERE id = $1 FOR UPDATE', [id]);
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Academic year not found.');
    }

    if (payload.isCurrent === true) {
      await client.query(
        'UPDATE academic_years SET is_current = FALSE WHERE id <> $1 AND is_current = TRUE',
        [id]
      );
    }

    const res = await client.query<{
      id: string;
      label: string;
      is_current: boolean;
      is_active: boolean;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `UPDATE academic_years
       SET label = $1,
           is_current = $2,
           is_active = $3
       WHERE id = $4
       RETURNING id, label, is_current, is_active, created_at, updated_at`,
      [
        payload.label?.trim() || existing.label,
        payload.isCurrent ?? existing.is_current,
        payload.isActive ?? existing.is_active,
        id,
      ]
    );

    const year = mapYearRow(res.rows[0]);
    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Updated academic year ${year.label}`,
        target: year.label,
        category: 'academic',
      },
      client
    );
    return year;
  }).then((year) => {
    invalidateAcademicsCache();
    return year;
  });
}

export async function deleteAcademicYear(
  actor: AuthenticatedUser,
  id: string
): Promise<{ deleted: true; id: string }> {
  const res = await query<{ id: string; label: string }>(
    'DELETE FROM academic_years WHERE id = $1 RETURNING id, label',
    [id]
  );
  if (!res.rows[0]) {
    throw new NotFoundError('Academic year not found.');
  }
  await writeAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `Deleted academic year ${res.rows[0].label}`,
    target: id,
    category: 'academic',
  });
  invalidateAcademicsCache();
  return { deleted: true, id };
}

// ---------------------------------------------------------------------------
// Branches
// ---------------------------------------------------------------------------

export async function listBranches(): Promise<BranchDto[]> {
  const cacheKey = 'branches';
  const cached = getAcademicsCached<BranchDto>(cacheKey);
  if (cached) {
    return cached;
  }
  const res = await query<{
    id: string;
    code: string;
    name: string;
    department_head: string | null;
    is_active: boolean;
    created_at: Date | string;
    updated_at: Date | string;
  }>('SELECT id, code, name, department_head, is_active, created_at, updated_at FROM branches ORDER BY code ASC');
  const rows = res.rows.map(mapBranchRow);
  setAcademicsCached(cacheKey, rows);
  return rows;
}

export async function createBranch(
  actor: AuthenticatedUser,
  payload: { code: string; name: string; departmentHead?: string; isActive?: boolean }
): Promise<BranchDto> {
  const code = payload.code.trim().toUpperCase();
  const id = `br-${code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${randomUUID().slice(0, 6)}`;
  const res = await query<{
    id: string;
    code: string;
    name: string;
    department_head: string | null;
    is_active: boolean;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `INSERT INTO branches (id, code, name, department_head, is_active)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, code, name, department_head, is_active, created_at, updated_at`,
    [id, code, payload.name.trim(), payload.departmentHead?.trim() ?? null, payload.isActive ?? true]
  );

  const branch = mapBranchRow(res.rows[0]);
  await writeAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `Created branch ${branch.code}`,
    target: branch.name,
    category: 'academic',
  });
  invalidateAcademicsCache();
  return branch;
}

export async function updateBranch(
  actor: AuthenticatedUser,
  id: string,
  payload: {
    code?: string;
    name?: string;
    departmentHead?: string | null;
    isActive?: boolean;
  }
): Promise<BranchDto> {
  const existingRes = await query<{
    id: string;
    code: string;
    name: string;
    department_head: string | null;
    is_active: boolean;
  }>('SELECT id, code, name, department_head, is_active FROM branches WHERE id = $1 LIMIT 1', [id]);
  const existing = existingRes.rows[0];
  if (!existing) {
    throw new NotFoundError('Branch not found.');
  }

  const nextCode = payload.code ? payload.code.trim().toUpperCase() : existing.code;
  const nextName = payload.name ? payload.name.trim() : existing.name;
  const nextHead =
    payload.departmentHead === undefined
      ? existing.department_head
      : payload.departmentHead === null
        ? null
        : payload.departmentHead.trim();
  const nextActive = payload.isActive ?? existing.is_active;

  const res = await query<{
    id: string;
    code: string;
    name: string;
    department_head: string | null;
    is_active: boolean;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `UPDATE branches
     SET code = $1,
         name = $2,
         department_head = $3,
         is_active = $4
     WHERE id = $5
     RETURNING id, code, name, department_head, is_active, created_at, updated_at`,
    [nextCode, nextName, nextHead, nextActive, id]
  );

  const branch = mapBranchRow(res.rows[0]);
  await writeAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `Updated branch ${branch.code}`,
    target: branch.name,
    category: 'academic',
  });
  invalidateAcademicsCache();
  return branch;
}

export async function deleteBranch(
  actor: AuthenticatedUser,
  id: string
): Promise<{ deleted: true; id: string }> {
  const res = await query<{ id: string; code: string }>(
    'DELETE FROM branches WHERE id = $1 RETURNING id, code',
    [id]
  );
  if (!res.rows[0]) {
    throw new NotFoundError('Branch not found.');
  }
  await writeAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `Deleted branch ${res.rows[0].code}`,
    target: id,
    category: 'academic',
  });
  invalidateAcademicsCache();
  return { deleted: true, id };
}

// ---------------------------------------------------------------------------
// Semesters
// ---------------------------------------------------------------------------

export async function listSemesters(): Promise<SemesterDto[]> {
  const cacheKey = 'semesters';
  const cached = getAcademicsCached<SemesterDto>(cacheKey);
  if (cached) {
    return cached;
  }
  const res = await query<{
    id: string;
    number: number;
    label: string;
    academic_year: string;
    is_available: boolean;
    created_at: Date | string;
    updated_at: Date | string;
  }>('SELECT id, number, label, academic_year, is_available, created_at, updated_at FROM semesters ORDER BY number ASC');
  const rows = res.rows.map(mapSemesterRow);
  setAcademicsCached(cacheKey, rows);
  return rows;
}

export async function createSemester(
  actor: AuthenticatedUser,
  payload: { number: number; label?: string; academicYear?: string; isAvailable?: boolean }
): Promise<SemesterDto> {
  const id = `sem-${payload.number}-${randomUUID().slice(0, 6)}`;
  const label = payload.label?.trim() || `Semester ${payload.number}`;
  const academicYear = payload.academicYear?.trim() || '2025-26';

  const res = await query<{
    id: string;
    number: number;
    label: string;
    academic_year: string;
    is_available: boolean;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `INSERT INTO semesters (id, number, label, academic_year, is_available)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, number, label, academic_year, is_available, created_at, updated_at`,
    [id, payload.number, label, academicYear, payload.isAvailable ?? true]
  );

  const semester = mapSemesterRow(res.rows[0]);
  await writeAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `Created ${semester.label}`,
    target: semester.academicYear,
    category: 'academic',
  });
  invalidateAcademicsCache();
  return semester;
}

export async function updateSemester(
  actor: AuthenticatedUser,
  id: string,
  payload: { number?: number; label?: string; academicYear?: string; isAvailable?: boolean }
): Promise<SemesterDto> {
  const existingRes = await query<{
    id: string;
    number: number;
    label: string;
    academic_year: string;
    is_available: boolean;
  }>('SELECT id, number, label, academic_year, is_available FROM semesters WHERE id = $1 LIMIT 1', [id]);
  const existing = existingRes.rows[0];
  if (!existing) {
    throw new NotFoundError('Semester not found.');
  }

  const res = await query<{
    id: string;
    number: number;
    label: string;
    academic_year: string;
    is_available: boolean;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `UPDATE semesters
     SET number = $1,
         label = $2,
         academic_year = $3,
         is_available = $4
     WHERE id = $5
     RETURNING id, number, label, academic_year, is_available, created_at, updated_at`,
    [
      payload.number ?? existing.number,
      payload.label?.trim() || existing.label,
      payload.academicYear?.trim() || existing.academic_year,
      payload.isAvailable ?? existing.is_available,
      id,
    ]
  );

  const semester = mapSemesterRow(res.rows[0]);
  await writeAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `Updated ${semester.label}`,
    target: semester.id,
    category: 'academic',
  });
  invalidateAcademicsCache();
  return semester;
}

export async function deleteSemester(
  actor: AuthenticatedUser,
  id: string
): Promise<{ deleted: true; id: string }> {
  const res = await query<{ id: string; label: string }>(
    'DELETE FROM semesters WHERE id = $1 RETURNING id, label',
    [id]
  );
  if (!res.rows[0]) {
    throw new NotFoundError('Semester not found.');
  }
  await writeAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `Deleted ${res.rows[0].label}`,
    target: id,
    category: 'academic',
  });
  invalidateAcademicsCache();
  return { deleted: true, id };
}

// ---------------------------------------------------------------------------
// Subjects
// ---------------------------------------------------------------------------

async function resolveBranchAndSemester(
  params: {
    branchRef: string;
    semesterId?: string;
    semesterNumber: number;
  },
  client?: PoolClient
): Promise<{
  branchId: string;
  branchCode: string;
  branchName: string;
  semesterId: string;
  semesterNumber: number;
}> {
  const exec = client ? client.query.bind(client) : query;
  const branchRes = await exec<{ id: string; code: string; name: string }>(
    `SELECT id, code, name
     FROM branches
     WHERE id = $1 OR LOWER(code) = LOWER($1) OR LOWER(name) = LOWER($1)
     LIMIT 1`,
    [params.branchRef.trim()]
  );
  const branch = branchRes.rows[0];
  if (!branch) {
    throw new BadRequestError(
      `Referenced branch '${params.branchRef}' does not exist.`,
      'BRANCH_NOT_FOUND'
    );
  }

  let semesterRow: { id: string; number: number } | undefined;
  if (params.semesterId) {
    const semById = await exec<{ id: string; number: number }>(
      'SELECT id, number FROM semesters WHERE id = $1 LIMIT 1',
      [params.semesterId.trim()]
    );
    semesterRow = semById.rows[0];
  } else {
    const semByNum = await exec<{ id: string; number: number }>(
      'SELECT id, number FROM semesters WHERE number = $1 LIMIT 1',
      [params.semesterNumber]
    );
    semesterRow = semByNum.rows[0];
  }

  if (!semesterRow) {
    throw new BadRequestError(
      `Semester ${params.semesterId || params.semesterNumber} is not configured in semesters table.`,
      'SEMESTER_NOT_FOUND'
    );
  }

  if (params.semesterId && semesterRow.number !== params.semesterNumber) {
    throw new ValidationError(
      `Referenced semesterId '${params.semesterId}' (semester ${semesterRow.number}) does not match semesterNumber ${params.semesterNumber}.`
    );
  }

  return {
    branchId: branch.id,
    branchCode: branch.code,
    branchName: branch.name,
    semesterId: semesterRow.id,
    semesterNumber: semesterRow.number,
  };
}

async function assertNoDuplicateSubjectInContext(
  client: PoolClient,
  params: {
    branchId: string;
    branchCode: string;
    semesterNumber: number;
    code: string;
    name: string;
    excludeSubjectId?: string;
  }
): Promise<void> {
  const values: unknown[] = [
    params.branchId,
    params.semesterNumber,
    params.code,
    params.name,
  ];
  const excludeClause = params.excludeSubjectId
    ? (() => {
        values.push(params.excludeSubjectId);
        return `AND id <> $${values.length}`;
      })()
    : '';

  const dupRes = await client.query<{ id: string; code: string; name: string }>(
    `SELECT id, code, name
     FROM subjects
     WHERE branch_id = $1
       AND semester_number = $2
       AND (LOWER(code) = LOWER($3) OR LOWER(name) = LOWER($4))
       ${excludeClause}
     LIMIT 1`,
    values
  );

  const dup = dupRes.rows[0];
  if (!dup) return;

  const isCodeDup = dup.code.toLowerCase() === params.code.toLowerCase();
  throw new ConflictError(
    isCodeDup
      ? `Subject code '${params.code}' already exists in ${params.branchCode} Semester ${params.semesterNumber}.`
      : `Subject name '${params.name}' already exists in ${params.branchCode} Semester ${params.semesterNumber}.`,
    'DUPLICATE_RESOURCE',
    {
      branchId: params.branchId,
      branchCode: params.branchCode,
      semesterNumber: params.semesterNumber,
      field: isCodeDup ? 'code' : 'name',
    }
  );
}

export async function listSubjects(filters: {
  branchId?: string;
  semesterNumber?: number;
  search?: string;
}): Promise<SubjectDto[]> {
  const cacheKey = `subjects:${JSON.stringify({
    branchId: filters.branchId ?? '',
    semesterNumber: filters.semesterNumber ?? '',
    search: filters.search ?? '',
  })}`;
  const cached = getAcademicsCached<SubjectDto>(cacheKey);
  if (cached) {
    return cached;
  }

  const conditions: string[] = [];
  const values: unknown[] = [];

  if (filters.branchId) {
    values.push(filters.branchId);
    const idx = values.length;
    conditions.push(`(s.branch_id = $${idx} OR LOWER(b.code) = LOWER($${idx}))`);
  }
  if (filters.semesterNumber !== undefined) {
    values.push(filters.semesterNumber);
    conditions.push(`s.semester_number = $${values.length}`);
  }
  if (filters.search) {
    values.push(`%${filters.search}%`);
    const idx = values.length;
    conditions.push(
      `(s.code ILIKE $${idx} OR s.name ILIKE $${idx} OR b.code ILIKE $${idx})`
    );
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await query<{
    id: string;
    code: string;
    name: string;
    branch_id: string;
    branch_code: string;
    branch_name: string;
    semester_id: string;
    semester_number: number;
    credits: number;
    description: string | null;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT s.id, s.code, s.name, s.branch_id, b.code AS branch_code, b.name AS branch_name,
            s.semester_id, s.semester_number, s.credits, s.description, s.created_at, s.updated_at
     FROM subjects s
     JOIN branches b ON b.id = s.branch_id
     ${whereSql}
     ORDER BY s.code ASC`,
    values
  );

  const rows = res.rows.map(mapSubjectRow);
  setAcademicsCached(cacheKey, rows);
  return rows;
}

export async function getSubjectById(id: string): Promise<SubjectDto> {
  const res = await query<{
    id: string;
    code: string;
    name: string;
    branch_id: string;
    branch_code: string;
    branch_name: string;
    semester_id: string;
    semester_number: number;
    credits: number;
    description: string | null;
    pyq_count: string;
    resource_count: string;
    created_at: Date | string;
    updated_at: Date | string;
  }>(
    `SELECT s.id, s.code, s.name, s.branch_id, b.code AS branch_code, b.name AS branch_name,
            s.semester_id, s.semester_number, s.credits, s.description, s.created_at, s.updated_at,
            (SELECT COUNT(*) FROM documents d WHERE d.subject_id = s.id AND d.category = 'PYQ' AND d.approval_status = 'APPROVED') AS pyq_count,
            (SELECT COUNT(*) FROM documents d WHERE d.subject_id = s.id AND d.category = 'STUDY_RESOURCE' AND d.approval_status = 'APPROVED') AS resource_count
     FROM subjects s
     JOIN branches b ON b.id = s.branch_id
     WHERE s.id = $1
     LIMIT 1`,
    [id]
  );

  if (!res.rows[0]) {
    throw new NotFoundError('Subject not found.');
  }
  return mapSubjectRow(res.rows[0]);
}

export async function createSubject(
  actor: AuthenticatedUser,
  payload: {
    code: string;
    name: string;
    branchId: string;
    semesterId?: string;
    semesterNumber: number;
    credits?: number;
    description?: string;
  }
): Promise<AcademicSubjectDto> {
  const code = payload.code.trim().toUpperCase();
  const name = payload.name.trim();

  return withTransaction(async (client) => {
    const resolved = await resolveBranchAndSemester(
      {
        branchRef: payload.branchId,
        semesterId: payload.semesterId,
        semesterNumber: payload.semesterNumber,
      },
      client
    );

    await assertNoDuplicateSubjectInContext(client, {
      branchId: resolved.branchId,
      branchCode: resolved.branchCode,
      semesterNumber: resolved.semesterNumber,
      code,
      name,
    });

    const id = `sub-${code.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${randomUUID().slice(0, 6)}`;

    const res = await client.query<{
      id: string;
      code: string;
      name: string;
      branch_id: string;
      semester_id: string;
      semester_number: number;
      credits: number;
      description: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `INSERT INTO subjects (
         id, code, name, branch_id, semester_id, semester_number, credits, description
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, code, name, branch_id, semester_id, semester_number, credits, description, created_at, updated_at`,
      [
        id,
        code,
        name,
        resolved.branchId,
        resolved.semesterId,
        resolved.semesterNumber,
        payload.credits ?? 4,
        payload.description?.trim() ?? '',
      ]
    );

    const subject = mapSubjectRow({
      ...res.rows[0],
      branch_code: resolved.branchCode,
      branch_name: resolved.branchName,
    });

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Created subject ${subject.code}`,
        target: subject.name,
        category: 'academic',
        metadata: {
          branchId: resolved.branchId,
          semesterId: resolved.semesterId,
          semesterNumber: subject.semesterNumber,
        },
      },
      client
    );

    return subject;
  }).then((subject) => {
    invalidateAcademicsCache();
    return subject;
  });
}

export async function updateSubject(
  actor: AuthenticatedUser,
  id: string,
  payload: {
    code?: string;
    name?: string;
    branchId?: string;
    semesterId?: string;
    semesterNumber?: number;
    credits?: number;
    description?: string;
  }
): Promise<AcademicSubjectDto> {
  return withTransaction(async (client) => {
    const existingRes = await client.query<{
      id: string;
      code: string;
      name: string;
      branch_id: string;
      semester_id: string;
      semester_number: number;
      credits: number;
      description: string | null;
    }>(
      'SELECT id, code, name, branch_id, semester_id, semester_number, credits, description FROM subjects WHERE id = $1 FOR UPDATE',
      [id]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new NotFoundError('Subject not found.');
    }

    const nextBranchRef = payload.branchId ?? existing.branch_id;
    const nextSemNumber = payload.semesterNumber ?? existing.semester_number;
    const nextSemId =
      payload.semesterId ??
      (payload.semesterNumber !== undefined ? undefined : existing.semester_id);

    const resolved = await resolveBranchAndSemester(
      {
        branchRef: nextBranchRef,
        semesterId: nextSemId,
        semesterNumber: nextSemNumber,
      },
      client
    );

    const nextCode = payload.code
      ? payload.code.trim().toUpperCase()
      : existing.code;
    const nextName = payload.name ? payload.name.trim() : existing.name;

    await assertNoDuplicateSubjectInContext(client, {
      branchId: resolved.branchId,
      branchCode: resolved.branchCode,
      semesterNumber: resolved.semesterNumber,
      code: nextCode,
      name: nextName,
      excludeSubjectId: id,
    });

    const res = await client.query<{
      id: string;
      code: string;
      name: string;
      branch_id: string;
      semester_id: string;
      semester_number: number;
      credits: number;
      description: string | null;
      created_at: Date | string;
      updated_at: Date | string;
    }>(
      `UPDATE subjects
       SET code = $1,
           name = $2,
           branch_id = $3,
           semester_id = $4,
           semester_number = $5,
           credits = $6,
           description = $7
       WHERE id = $8
       RETURNING id, code, name, branch_id, semester_id, semester_number, credits, description, created_at, updated_at`,
      [
        nextCode,
        nextName,
        resolved.branchId,
        resolved.semesterId,
        resolved.semesterNumber,
        payload.credits ?? existing.credits,
        payload.description !== undefined
          ? payload.description.trim()
          : existing.description ?? '',
        id,
      ]
    );

    const subject = mapSubjectRow({
      ...res.rows[0],
      branch_code: resolved.branchCode,
      branch_name: resolved.branchName,
    });

    await writeAuditLog(
      {
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: `Updated subject ${subject.code}`,
        target: subject.name,
        category: 'academic',
        metadata: {
          branchId: resolved.branchId,
          semesterId: resolved.semesterId,
          semesterNumber: subject.semesterNumber,
        },
      },
      client
    );

    return subject;
  }).then((subject) => {
    invalidateAcademicsCache();
    return subject;
  });
}

export async function deleteSubject(
  actor: AuthenticatedUser,
  id: string
): Promise<{ deleted: true; id: string }> {
  const res = await query<{ id: string; code: string }>(
    'DELETE FROM subjects WHERE id = $1 RETURNING id, code',
    [id]
  );
  if (!res.rows[0]) {
    throw new NotFoundError('Subject not found.');
  }
  await writeAuditLog({
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: `Deleted subject ${res.rows[0].code}`,
    target: id,
    category: 'academic',
  });
  invalidateAcademicsCache();
  return { deleted: true, id };
}
