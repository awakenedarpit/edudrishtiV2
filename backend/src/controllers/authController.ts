import type { NextFunction, Request, Response } from 'express';
import { extractBearerToken } from '../middleware/auth';
import * as authService from '../services/authService';
import type { PortalType } from '../services/common';
import { sendError, sendSuccess } from '../utils/response';

export async function postLocalLogin(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = (req.validated?.body ?? req.body) as {
      identifier?: string;
      email?: string;
      username?: string;
      password: string;
      portal?: PortalType;
    };
    const identifier = (body.identifier || body.email || body.username || '').trim();
    const result = await authService.localLogin({
      identifier,
      password: body.password,
      portal: body.portal,
    });
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postCompleteNewPassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const body = (req.validated?.body ?? req.body) as {
      challengeToken?: string;
      session?: string;
      newPassword: string;
      portal?: PortalType;
    };
    const challengeToken = (body.challengeToken || body.session || '').trim();
    const result = await authService.completeNewPassword({
      challengeToken,
      newPassword: body.newPassword,
      portal: body.portal,
    });
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postChangePassword(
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
      oldPassword?: string;
      currentPassword?: string;
      newPassword: string;
    };
    const oldPassword = body.oldPassword ?? body.currentPassword ?? '';
    const result = await authService.changePassword({
      user: req.auth.user,
      oldPassword,
      newPassword: body.newPassword,
    });
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postLogout(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawToken = extractBearerToken(req);
    const result = await authService.logoutSession({
      auth: req.auth,
      rawToken,
    });
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getMe(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const queryData = (req.validated?.query ?? req.query) as {
      portal?: PortalType;
    };
    const result = await authService.getCurrentUser({
      user: req.auth.user,
      portal: queryData.portal,
    });
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function updateProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const rawBody = (req.validated?.body ?? req.body ?? {}) as Record<
      string,
      unknown
    >;
    const result = await authService.updateMyProfile({
      user: req.auth.user,
      rawBody,
    });
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}
