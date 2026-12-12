import { Router } from 'express';
import { env } from '../config/env';
import * as tutorOnboardingController from '../controllers/tutorOnboardingController';
import { requireAuth, requireRole } from '../middleware/auth';
import { createSlidingWindowRateLimiter } from '../middleware/rateLimit';
import {
  validate,
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate';
import {
  applicationIdParamSchema,
  assessmentIdParamSchema,
  generateAssessmentSchema,
  listAdminApplicationsQuerySchema,
  reviewApplicationSchema,
  submitAssessmentSchema,
  upsertTutorPreferencesSchema,
} from '../validators/tutorOnboarding';

const router = Router();

export const assessmentGenerateRateLimiter = createSlidingWindowRateLimiter({
  windowMs: env.CHAT_RATE_LIMIT_WINDOW_MS,
  max: Math.max(5, Math.min(env.CHAT_RATE_LIMIT_MAX, 20)),
  keyPrefix: 'tutor-assessment-gen',
  message: 'Too many assessment generation requests. Please wait before trying again.',
});

router.use(requireAuth);

// Student onboarding & assessment endpoints
router.get('/profile', tutorOnboardingController.getProfile);
router.put(
  '/preferences',
  validateBody(upsertTutorPreferencesSchema),
  tutorOnboardingController.putPreferences
);
router.post(
  '/assessments/generate',
  assessmentGenerateRateLimiter,
  validateBody(generateAssessmentSchema),
  tutorOnboardingController.postGenerateAssessment
);
router.post(
  '/assessments/:assessmentId/submit',
  validate({
    params: assessmentIdParamSchema,
    body: submitAssessmentSchema,
  }),
  tutorOnboardingController.postSubmitAssessment
);
router.get(
  '/assessments/:assessmentId',
  validateParams(assessmentIdParamSchema),
  tutorOnboardingController.getAssessment
);
router.get('/application', tutorOnboardingController.getApplication);
router.get('/approved', tutorOnboardingController.getApprovedTutors);

// Admin review endpoints
router.get(
  '/admin/applications',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  validateQuery(listAdminApplicationsQuerySchema),
  tutorOnboardingController.getAdminApplications
);
router.patch(
  '/admin/applications/:applicationId/review',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  validate({
    params: applicationIdParamSchema,
    body: reviewApplicationSchema,
  }),
  tutorOnboardingController.patchAdminReviewApplication
);

export default router;
