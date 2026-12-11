import type { NextFunction, Request, Response } from 'express';
import * as notificationsService from '../services/notificationsService';
import { sendError, sendSuccess } from '../utils/response';

function requireAuthenticatedUser(req: Request, res: Response) {
  if (!req.auth) {
    sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
    return null;
  }
  return req.auth.user;
}

export async function getNotifications(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const q = (req.validated?.query ?? req.query) as {
      page?: number;
      limit?: number;
      isRead?: 'all' | 'true' | 'false';
      unreadOnly?: boolean;
      type?: string;
    };

    const result = await notificationsService.listNotifications(user, {
      page: q.page ?? 1,
      limit: q.limit ?? 20,
      isRead: q.isRead,
      unreadOnly: q.unreadOnly,
      type: q.type,
    });
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getUnreadCount(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const result = await notificationsService.getUnreadNotificationCount(user);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function patchNotificationRead(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const notification = await notificationsService.markNotificationRead(user, id);
    sendSuccess(res, { notification });
  } catch (err) {
    next(err);
  }
}

export async function patchReadAllNotifications(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const result = await notificationsService.markAllNotificationsRead(user);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function deleteNotification(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const result = await notificationsService.deleteNotification(user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getNotificationPreferences(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const result = await notificationsService.getNotificationPreferences(user);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function patchNotificationPreferences(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const patch = (req.validated?.body ?? req.body) as notificationsService.UpdateNotificationPreferencesPatch;
    const result = await notificationsService.updateNotificationPreferences(user, patch);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}
