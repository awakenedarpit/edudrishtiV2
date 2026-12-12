import type { NextFunction, Request, Response } from 'express';
import * as chatbotService from '../services/chatbotService';
import { sendCreated, sendError, sendSuccess } from '../utils/response';

function requireAuthenticatedUser(req: Request, res: Response) {
  if (!req.auth) {
    sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
    return null;
  }
  return req.auth.user;
}

export async function getChatSessions(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const sessions = await chatbotService.listChatSessions(user);
    sendSuccess(res, { sessions });
  } catch (err) {
    next(err);
  }
}

export async function postChatSession(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const body = (req.validated?.body ?? req.body) as {
      title: string;
      subjectContext?: string | null;
      learningLevel?: string | null;
    };

    const session = await chatbotService.createChatSession(user, body);
    sendCreated(res, { session });
  } catch (err) {
    next(err);
  }
}

export async function patchChatSession(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const { sessionId } = (req.validated?.params ?? req.params) as { sessionId: string };
    const body = (req.validated?.body ?? req.body) as {
      title?: string;
      subjectContext?: string | null;
      learningLevel?: string | null;
    };

    const session = await chatbotService.updateChatSession(user, sessionId, body);
    sendSuccess(res, { session });
  } catch (err) {
    next(err);
  }
}

export async function deleteChatSession(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const { sessionId } = (req.validated?.params ?? req.params) as { sessionId: string };
    const result = await chatbotService.deleteChatSession(user, sessionId);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getChatMessages(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const { sessionId } = (req.validated?.params ?? req.params) as { sessionId: string };
    const result = await chatbotService.listChatMessages(user, sessionId);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postChatMessage(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const { sessionId } = (req.validated?.params ?? req.params) as { sessionId: string };
    const { content } = (req.validated?.body ?? req.body) as { content: string };

    const result = await chatbotService.sendChatMessage(user, sessionId, content);
    sendCreated(res, result);
  } catch (err) {
    next(err);
  }
}
