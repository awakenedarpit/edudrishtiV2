import type { NextFunction, Request, Response } from 'express';
import * as peerConnectService from '../services/peerConnectService';
import { sendCreated, sendError, sendSuccess } from '../utils/response';

export async function getProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const profile = await peerConnectService.getMyPeerProfile(req.auth.user);
    sendSuccess(res, { profile });
  } catch (err) {
    next(err);
  }
}

export async function putProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as Parameters<
      typeof peerConnectService.upsertMyPeerProfile
    >[1];
    const profile = await peerConnectService.upsertMyPeerProfile(
      req.auth.user,
      body
    );
    sendSuccess(res, { profile });
  } catch (err) {
    next(err);
  }
}

export async function postBlock(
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
      blockedUserId: string;
      reason?: string;
    };
    const result = await peerConnectService.blockPeerUser(
      req.auth.user,
      body.blockedUserId,
      body.reason ?? ''
    );
    sendCreated(res, result);
  } catch (err) {
    next(err);
  }
}

export async function deleteBlock(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { blockedUserId } = (req.validated?.params ?? req.params) as {
      blockedUserId: string;
    };
    const result = await peerConnectService.unblockPeerUser(
      req.auth.user,
      blockedUserId
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postRequest(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as Parameters<
      typeof peerConnectService.createPeerLearningRequest
    >[1];
    const result = await peerConnectService.createPeerLearningRequest(
      req.auth.user,
      body
    );
    sendCreated(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getRequests(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const requests = await peerConnectService.listMyPeerLearningRequests(
      req.auth.user
    );
    sendSuccess(res, { requests, count: requests.length });
  } catch (err) {
    next(err);
  }
}

export async function patchRequest(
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
      status: 'CLOSED' | 'CANCELLED';
    };
    const request = await peerConnectService.updatePeerLearningRequestStatus(
      req.auth.user,
      requestId,
      status
    );
    sendSuccess(res, { request });
  } catch (err) {
    next(err);
  }
}

export async function getRecommendations(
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
    const result = await peerConnectService.getRecommendationsForRequest(
      req.auth.user,
      requestId
    );
    sendSuccess(res, {
      request: result.request,
      requestId: result.requestId,
      opportunityId: result.opportunityId,
      directRecommendations: result.directRecommendations,
      reciprocalRecommendations: result.reciprocalRecommendations,
      recommendations: result.recommendations,
      count: result.recommendations.length,
    });
  } catch (err) {
    next(err);
  }
}

export async function getTeachingOpportunities(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const feed = await peerConnectService.listTeachingOpportunitiesFeed(
      req.auth.user
    );
    sendSuccess(res, feed);
  } catch (err) {
    next(err);
  }
}

export async function getStudentProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { studentId } = (req.validated?.params ?? req.params) as {
      studentId: string;
    };
    const profile = await peerConnectService.getPublicPeerProfile(
      req.auth.user,
      studentId
    );
    sendSuccess(res, { profile });
  } catch (err) {
    next(err);
  }
}

export async function postMatch(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as Parameters<
      typeof peerConnectService.createPeerMatchRequest
    >[1];
    const match = await peerConnectService.createPeerMatchRequest(
      req.auth.user,
      body
    );
    sendCreated(res, { match });
  } catch (err) {
    next(err);
  }
}

export async function getMatches(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const overview = await peerConnectService.listMyPeerMatches(req.auth.user);
    sendSuccess(res, overview);
  } catch (err) {
    next(err);
  }
}

export async function getMatchById(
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
    const match = await peerConnectService.getPeerMatchById(req.auth.user, id);
    sendSuccess(res, { match });
  } catch (err) {
    next(err);
  }
}

export async function patchMatch(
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
    const { action } = (req.validated?.body ?? req.body) as {
      action: peerConnectService.PeerMatchAction;
    };
    const match = await peerConnectService.respondToPeerMatch(
      req.auth.user,
      id,
      action
    );
    sendSuccess(res, { match });
  } catch (err) {
    next(err);
  }
}
