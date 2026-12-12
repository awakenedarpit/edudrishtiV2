import type { NextFunction, Request, Response } from 'express';
import * as tutorOnboardingService from '../services/tutorOnboardingService';
import { sendCreated, sendError, sendSuccess } from '../utils/response';

function requireAuthenticatedUser(req: Request, res: Response) {
  if (!req.auth) {
    sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
    return null;
  }
  return req.auth.user;
}

export async function getProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const result = await tutorOnboardingService.getMyTutorOnboardingProfile(user);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function putPreferences(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const body = (req.validated?.body ?? req.body) as Parameters<
      typeof tutorOnboardingService.upsertTutorPreferences
    >[1];

    const result = await tutorOnboardingService.upsertTutorPreferences(user, body);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postGenerateAssessment(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const body = (req.validated?.body ?? req.body) as Parameters<
      typeof tutorOnboardingService.generateTutorAssessment
    >[1];

    const result = await tutorOnboardingService.generateTutorAssessment(user, body);
    sendCreated(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postSubmitAssessment(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const { assessmentId } = (req.validated?.params ?? req.params) as {
      assessmentId: string;
    };
    const body = (req.validated?.body ?? req.body) as Parameters<
      typeof tutorOnboardingService.submitTutorAssessment
    >[2];

    const result = await tutorOnboardingService.submitTutorAssessment(
      user,
      assessmentId,
      body
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getAssessment(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const { assessmentId } = (req.validated?.params ?? req.params) as {
      assessmentId: string;
    };

    const result = await tutorOnboardingService.getTutorAssessmentById(
      user,
      assessmentId
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getApplication(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const result = await tutorOnboardingService.getMyTutorApplication(user);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getApprovedTutors(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const tutors = await tutorOnboardingService.listApprovedTutors();
    sendSuccess(res, { tutors });
  } catch (err) {
    next(err);
  }
}

export async function getAdminApplications(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const { status } = (req.validated?.query ?? req.query) as {
      status?: tutorOnboardingService.TutorApplicationStatus;
    };

    const applications =
      await tutorOnboardingService.listAdminTutorApplications(status);
    sendSuccess(res, { applications });
  } catch (err) {
    next(err);
  }
}

export async function patchAdminReviewApplication(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = requireAuthenticatedUser(req, res);
    if (!user) return;

    const { applicationId } = (req.validated?.params ?? req.params) as {
      applicationId: string;
    };
    const body = (req.validated?.body ?? req.body) as {
      status?: tutorOnboardingService.TutorApplicationStatus;
      decision?: tutorOnboardingService.TutorApplicationStatus;
      adminNotes?: string | null;
      verifiedQualificationNotes?: string | null;
    };

    const resolvedStatus = body.status ?? body.decision!;
    const result = await tutorOnboardingService.reviewTutorApplication(
      user,
      applicationId,
      {
        status: resolvedStatus,
        adminNotes: body.adminNotes,
        verifiedQualificationNotes: body.verifiedQualificationNotes,
      }
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}
