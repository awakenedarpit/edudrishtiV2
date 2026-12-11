import type { NextFunction, Request, Response } from 'express';
import * as learningOpportunitiesService from '../services/learningOpportunitiesService';
import { sendCreated, sendError, sendSuccess } from '../utils/response';

export async function getTopics(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { subjectId } = (req.validated?.query ?? req.query) as {
      subjectId?: string;
    };
    const topics = await learningOpportunitiesService.listSubjectTopics(subjectId);
    sendSuccess(res, { topics, count: topics.length });
  } catch (err) {
    next(err);
  }
}

export async function listOpportunities(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const q = (req.validated?.query ?? req.query) as Parameters<
      typeof learningOpportunitiesService.listLearningOpportunities
    >[1];
    const result = await learningOpportunitiesService.listLearningOpportunities(
      req.auth.user,
      q
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getOpportunityById(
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
    const opportunity =
      await learningOpportunitiesService.getLearningOpportunityById(
        req.auth.user,
        id
      );
    sendSuccess(res, { opportunity });
  } catch (err) {
    next(err);
  }
}

export async function createOpportunity(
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
      typeof learningOpportunitiesService.createLearningOpportunity
    >[1];
    const result = await learningOpportunitiesService.createLearningOpportunity(
      req.auth.user,
      body
    );
    sendCreated(res, result);
  } catch (err) {
    next(err);
  }
}

export async function updateOpportunity(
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
      typeof learningOpportunitiesService.updateLearningOpportunity
    >[2];
    const opportunity =
      await learningOpportunitiesService.updateLearningOpportunity(
        req.auth.user,
        id,
        body
      );
    sendSuccess(res, { opportunity });
  } catch (err) {
    next(err);
  }
}

export async function updateOpportunityStatus(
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
      typeof learningOpportunitiesService.updateLearningOpportunityStatus
    >[2];
    const opportunity =
      await learningOpportunitiesService.updateLearningOpportunityStatus(
        req.auth.user,
        id,
        body
      );
    sendSuccess(res, { opportunity });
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
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const bundle =
      await learningOpportunitiesService.getRecommendationsForOpportunity(
        req.auth.user,
        id
      );
    sendSuccess(res, {
      ...bundle,
      count: bundle.recommendations.length,
    });
  } catch (err) {
    next(err);
  }
}
