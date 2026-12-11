import type { NextFunction, Request, Response } from 'express';
import * as dashboardService from '../services/dashboardService';
import { sendError, sendSuccess } from '../utils/response';

export async function getAdminDashboard(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const summary = await dashboardService.getAdminDashboard();
    sendSuccess(res, summary);
  } catch (err) {
    next(err);
  }
}

export async function getStudentDashboard(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const summary = await dashboardService.getStudentDashboard(req.auth.user);
    sendSuccess(res, summary);
  } catch (err) {
    next(err);
  }
}
