import type { NextFunction, Request, Response } from 'express';
import * as collaborationService from '../services/collaborationService';
import { sendCreated, sendError, sendSuccess } from '../utils/response';

export async function getCollaborations(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const collaborations = await collaborationService.listMyCollaborations(
      req.auth.user
    );
    sendSuccess(res, { collaborations, count: collaborations.length });
  } catch (err) {
    next(err);
  }
}

export async function getCollaborationById(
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
    const detail = await collaborationService.getCollaborationDetail(
      req.auth.user,
      id
    );
    sendSuccess(res, detail);
  } catch (err) {
    next(err);
  }
}

export async function patchCollaboration(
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
      status: collaborationService.CollaborationStatus;
    };
    const collaboration = await collaborationService.updateCollaborationStatus(
      req.auth.user,
      id,
      status
    );
    sendSuccess(res, { collaboration });
  } catch (err) {
    next(err);
  }
}

export async function postCollaborationSession(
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
    const body = (req.validated?.body ?? req.body) as Parameters<
      typeof collaborationService.proposeCollaborationSession
    >[2];
    const session = await collaborationService.proposeCollaborationSession(
      req.auth.user,
      id,
      body
    );
    sendCreated(res, { session });
  } catch (err) {
    next(err);
  }
}

export async function patchSession(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { sessionId } = (req.validated?.params ?? req.params) as {
      sessionId: string;
    };
    const body = (req.validated?.body ?? req.body) as Parameters<
      typeof collaborationService.respondToCollaborationSession
    >[2];
    const session = await collaborationService.respondToCollaborationSession(
      req.auth.user,
      sessionId,
      body
    );
    sendSuccess(res, { session });
  } catch (err) {
    next(err);
  }
}

export async function postCollaborationFeedback(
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
    const body = (req.validated?.body ?? req.body) as Parameters<
      typeof collaborationService.submitCollaborationFeedback
    >[2];
    const feedback = await collaborationService.submitCollaborationFeedback(
      req.auth.user,
      id,
      body
    );
    sendCreated(res, { feedback });
  } catch (err) {
    next(err);
  }
}
