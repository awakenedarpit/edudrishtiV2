import type { NextFunction, Request, Response } from 'express';
import * as academicsService from '../services/academicsService';
import { sendCreated, sendError, sendSuccess } from '../utils/response';

// Academic Years
export async function getAcademicYears(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const years = await academicsService.listAcademicYears();
    res.setHeader('Cache-Control', 'private, max-age=300, stale-while-revalidate=60');
    sendSuccess(res, { years });
  } catch (err) {
    next(err);
  }
}

export async function postAcademicYear(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const year = await academicsService.createAcademicYear(
      req.auth.user,
      (req.validated?.body ?? req.body) as {
        label: string;
        isCurrent?: boolean;
        isActive?: boolean;
      }
    );
    sendCreated(res, { year });
  } catch (err) {
    next(err);
  }
}

export async function patchAcademicYear(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const year = await academicsService.updateAcademicYear(
      req.auth.user,
      id,
      (req.validated?.body ?? req.body) as {
        label?: string;
        isCurrent?: boolean;
        isActive?: boolean;
      }
    );
    sendSuccess(res, { year });
  } catch (err) {
    next(err);
  }
}

export async function deleteAcademicYear(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const result = await academicsService.deleteAcademicYear(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

// Branches
export async function getBranches(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const branches = await academicsService.listBranches();
    res.setHeader('Cache-Control', 'private, max-age=300, stale-while-revalidate=60');
    sendSuccess(res, { branches });
  } catch (err) {
    next(err);
  }
}

export async function postBranch(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const branch = await academicsService.createBranch(
      req.auth.user,
      (req.validated?.body ?? req.body) as {
        code: string;
        name: string;
        departmentHead?: string;
        isActive?: boolean;
      }
    );
    sendCreated(res, { branch });
  } catch (err) {
    next(err);
  }
}

export async function patchBranch(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const branch = await academicsService.updateBranch(
      req.auth.user,
      id,
      (req.validated?.body ?? req.body) as {
        code?: string;
        name?: string;
        departmentHead?: string | null;
        isActive?: boolean;
      }
    );
    sendSuccess(res, { branch });
  } catch (err) {
    next(err);
  }
}

export async function deleteBranch(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const result = await academicsService.deleteBranch(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

// Semesters
export async function getSemesters(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const semesters = await academicsService.listSemesters();
    res.setHeader('Cache-Control', 'private, max-age=300, stale-while-revalidate=60');
    sendSuccess(res, { semesters });
  } catch (err) {
    next(err);
  }
}

export async function postSemester(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const semester = await academicsService.createSemester(
      req.auth.user,
      (req.validated?.body ?? req.body) as {
        number: number;
        label?: string;
        academicYear?: string;
        isAvailable?: boolean;
      }
    );
    sendCreated(res, { semester });
  } catch (err) {
    next(err);
  }
}

export async function patchSemester(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const semester = await academicsService.updateSemester(
      req.auth.user,
      id,
      (req.validated?.body ?? req.body) as {
        number?: number;
        label?: string;
        academicYear?: string;
        isAvailable?: boolean;
      }
    );
    sendSuccess(res, { semester });
  } catch (err) {
    next(err);
  }
}

export async function deleteSemester(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const result = await academicsService.deleteSemester(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

// Subjects
export async function getSubjects(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const q = (req.validated?.query ?? req.query) as {
      branchId?: string;
      semesterNumber?: number;
      search?: string;
    };
    const subjects = await academicsService.listSubjects(q);
    res.setHeader('Cache-Control', 'private, max-age=300, stale-while-revalidate=60');
    sendSuccess(res, { subjects });
  } catch (err) {
    next(err);
  }
}

export async function getSubjectById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const subject = await academicsService.getSubjectById(id);
    sendSuccess(res, { subject });
  } catch (err) {
    next(err);
  }
}

export async function postSubject(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const subject = await academicsService.createSubject(
      req.auth.user,
      (req.validated?.body ?? req.body) as {
        code: string;
        name: string;
        branchId: string;
        semesterId?: string;
        semesterNumber: number;
        credits?: number;
        description?: string;
      }
    );
    sendCreated(res, { subject });
  } catch (err) {
    next(err);
  }
}

export async function patchSubject(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const subject = await academicsService.updateSubject(
      req.auth.user,
      id,
      (req.validated?.body ?? req.body) as {
        code?: string;
        name?: string;
        branchId?: string;
        semesterId?: string;
        semesterNumber?: number;
        credits?: number;
        description?: string;
      }
    );
    sendSuccess(res, { subject });
  } catch (err) {
    next(err);
  }
}

export async function deleteSubject(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const result = await academicsService.deleteSubject(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}
