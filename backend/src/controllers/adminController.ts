import type { NextFunction, Request, Response } from 'express';
import * as adminService from '../services/adminService';
import type { AccountStatus, AdminPermission, UserRole } from '../types';
import { ForbiddenError } from '../utils/errors';
import { sendCreated, sendError, sendSuccess } from '../utils/response';

export async function getUsers(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const q = (req.validated?.query ?? req.query) as {
      role?: UserRole;
      status?: AccountStatus;
      search?: string;
      limit?: number;
      offset?: number;
    };
    const result = await adminService.listUsers(req.auth.user, q);
    sendSuccess(res, { users: result.users }, 200, { total: result.total });
  } catch (err) {
    next(err);
  }
}

export async function postUser(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as {
      name: string;
      email: string;
      memberId?: string;
      studentId?: string;
      adminId?: string;
      role?: UserRole;
      branch?: string;
      semester?: number;
      academicYear?: string;
      permissions?: AdminPermission[];
      status?: AccountStatus;
      tempPassword?: string;
      temporaryPassword?: string;
    };
    const targetRole: UserRole = body.role ?? 'STUDENT';
    const actor = req.auth.user;

    if (targetRole === 'ADMIN' || targetRole === 'SUPER_ADMIN') {
      if (actor.role !== 'SUPER_ADMIN') {
        throw new ForbiddenError(
          'Portal administrators can only provision student accounts.',
          'ROLE_ELEVATION_FORBIDDEN'
        );
      }
      const result = await adminService.createAdmin({
        actor,
        payload: {
          name: body.name,
          email: body.email,
          memberId: body.memberId,
          adminId: body.adminId,
          role: targetRole,
          permissions: body.permissions,
          status: body.status,
          tempPassword: body.tempPassword,
          temporaryPassword: body.temporaryPassword,
        },
      });
      sendCreated(res, { user: result.admin, admin: result.admin });
      return;
    }

    const result = await adminService.createStudent({
      actor,
      payload: {
        name: body.name,
        email: body.email,
        memberId: body.memberId,
        studentId: body.studentId,
        branch: body.branch ?? '',
        semester: body.semester ?? 1,
        academicYear: body.academicYear,
        status: body.status,
        tempPassword: body.tempPassword,
        temporaryPassword: body.temporaryPassword,
        role: 'STUDENT',
      },
    });
    sendCreated(res, {
      user: result.student,
      student: result.student,
      inviteSent: result.inviteSent,
      message: result.message,
    });
  } catch (err) {
    next(err);
  }
}

export async function getUserById(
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
    const user = await adminService.getUserById(req.auth.user, id);
    sendSuccess(res, { user });
  } catch (err) {
    next(err);
  }
}

export async function patchUserStatus(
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
    const { status } = (req.validated?.body ?? req.body) as {
      status: AccountStatus;
    };
    const result = await adminService.updateUserStatus(
      req.auth.user,
      id,
      status
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getStudents(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const q = (req.validated?.query ?? req.query) as {
      branch?: string;
      semester?: number;
      status?: AccountStatus;
      search?: string;
      limit?: number;
      offset?: number;
    };
    const result = await adminService.listStudents(q);
    sendSuccess(res, { students: result.students }, 200, { total: result.total });
  } catch (err) {
    next(err);
  }
}

export async function postStudent(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as {
      name: string;
      email: string;
      memberId?: string;
      studentId?: string;
      branch: string;
      semester: number;
      academicYear?: string;
      status?: AccountStatus;
      tempPassword?: string;
      temporaryPassword?: string;
      role?: string;
    };
    const result = await adminService.createStudent({
      actor: req.auth.user,
      payload: body,
    });
    sendCreated(res, result);
  } catch (err) {
    next(err);
  }
}

export async function patchStudent(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { userId } = (req.validated?.params ?? req.params) as {
      userId: string;
    };
    const body = (req.validated?.body ?? req.body) as {
      name?: string;
      branch?: string;
      semester?: number;
      academicYear?: string;
      status?: AccountStatus;
      role?: string;
    };
    const result = await adminService.updateStudent({
      actor: req.auth.user,
      userId,
      payload: body,
    });
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getAdmins(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const result = await adminService.listAdmins();
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as {
      name: string;
      email: string;
      memberId?: string;
      adminId?: string;
      role?: 'ADMIN' | 'SUPER_ADMIN';
      permissions?: AdminPermission[];
      status?: AccountStatus;
      tempPassword?: string;
      temporaryPassword?: string;
    };
    const result = await adminService.createAdmin({
      actor: req.auth.user,
      payload: body,
    });
    sendCreated(res, result);
  } catch (err) {
    next(err);
  }
}

export async function patchAdmin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { userId } = (req.validated?.params ?? req.params) as {
      userId: string;
    };
    const body = (req.validated?.body ?? req.body) as {
      name?: string;
      role?: 'ADMIN' | 'SUPER_ADMIN';
      permissions?: AdminPermission[];
      status?: AccountStatus;
    };
    const result = await adminService.updateAdmin({
      actor: req.auth.user,
      userId,
      payload: body,
    });
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getAuditLogs(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const q = (req.validated?.query ?? req.query) as {
      category?: string;
      limit: number;
      offset: number;
    };
    const result = await adminService.listAuditLogs({
      category: q.category,
      limit: q.limit ?? 50,
      offset: q.offset ?? 0,
    });
    sendSuccess(res, { logs: result.logs }, 200, {
      total: result.total,
      limit: q.limit ?? 50,
      offset: q.offset ?? 0,
    });
  } catch (err) {
    next(err);
  }
}
