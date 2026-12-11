import type { NextFunction, Request, Response } from 'express';
import * as peerLearningService from '../services/peerLearningService';
import { sendCreated, sendError, sendSuccess } from '../utils/response';

export async function getTutors(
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
      subject?: string;
      branch?: string;
      available?: boolean;
    };
    const result = await peerLearningService.listTutors(q, req.auth.user);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postTutorProfile(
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
      subjects: string[];
      expertise?: string[];
      availability?: string[];
      hourlyNote?: string;
      isAvailable?: boolean;
    };
    const tutor = await peerLearningService.upsertTutorProfile(
      req.auth.user,
      body
    );
    sendSuccess(res, { tutor });
  } catch (err) {
    next(err);
  }
}

export async function getTutorRequests(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const requests = await peerLearningService.listTutoringRequests(
      req.auth.user
    );
    sendSuccess(res, { requests, count: requests.length });
  } catch (err) {
    next(err);
  }
}

export async function postTutorRequest(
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
      tutorId: string;
      subject: string;
      topic: string;
      preferredTime?: string;
      note?: string;
    };
    const request = await peerLearningService.createTutoringRequest(
      req.auth.user,
      body
    );
    sendCreated(res, { request });
  } catch (err) {
    next(err);
  }
}

export async function patchTutorRequest(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { requestId } = (req.validated?.params ?? req.params) as {
      requestId: string;
    };
    const { status } = (req.validated?.body ?? req.body) as {
      status: 'Accepted' | 'Declined' | 'Completed' | 'Cancelled';
    };
    const request = await peerLearningService.respondTutoringRequest(
      req.auth.user,
      requestId,
      status
    );
    sendSuccess(res, { request });
  } catch (err) {
    next(err);
  }
}

export async function getMatchingRecommendations(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const recommendations =
      await peerLearningService.getMatchingRecommendations(req.auth.user);
    sendSuccess(res, { recommendations, count: recommendations.length });
  } catch (err) {
    next(err);
  }
}

export async function postAcceptMatch(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { matchId } = (req.validated?.params ?? req.params) as {
      matchId: string;
    };
    const match = await peerLearningService.respondToMatch(
      req.auth.user,
      matchId,
      'CONNECTED'
    );
    sendSuccess(res, { match });
  } catch (err) {
    next(err);
  }
}

export async function postDeclineMatch(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { matchId } = (req.validated?.params ?? req.params) as {
      matchId: string;
    };
    const match = await peerLearningService.respondToMatch(
      req.auth.user,
      matchId,
      'DISMISSED'
    );
    sendSuccess(res, { match });
  } catch (err) {
    next(err);
  }
}
