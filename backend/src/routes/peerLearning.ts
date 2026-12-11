import { Router } from 'express';
import * as peerLearningController from '../controllers/peerLearningController';
import { requireAuth } from '../middleware/auth';
import {
  validate,
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate';
import {
  createTutorRequestSchema,
  listTutorsQuerySchema,
  matchIdParamSchema,
  respondTutorRequestSchema,
  tutorRequestIdParamSchema,
  upsertTutorProfileSchema,
} from '../validators/collaboration';

const router = Router();

router.use(requireAuth);

// Peer Tutors & Requests
router.get(
  '/tutors',
  validateQuery(listTutorsQuerySchema),
  peerLearningController.getTutors
);
router.post(
  '/tutors',
  validateBody(upsertTutorProfileSchema),
  peerLearningController.postTutorProfile
);
router.get('/tutors/requests', peerLearningController.getTutorRequests);
router.post(
  '/tutors/requests',
  validateBody(createTutorRequestSchema),
  peerLearningController.postTutorRequest
);
router.patch(
  '/tutors/requests/:requestId',
  validate({
    params: tutorRequestIdParamSchema,
    body: respondTutorRequestSchema,
  }),
  peerLearningController.patchTutorRequest
);

// Smart Compatibility Matching
router.get(
  '/matching/recommendations',
  peerLearningController.getMatchingRecommendations
);
router.post(
  '/matching/:matchId/accept',
  validateParams(matchIdParamSchema),
  peerLearningController.postAcceptMatch
);
router.post(
  '/matching/:matchId/decline',
  validateParams(matchIdParamSchema),
  peerLearningController.postDeclineMatch
);

export default router;
