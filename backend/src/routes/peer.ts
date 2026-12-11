import { Router } from 'express';
import * as collaborationController from '../controllers/collaborationController';
import * as peerConnectController from '../controllers/peerConnectController';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  validate,
  validateBody,
  validateParams,
} from '../middleware/validate';
import {
  collaborationIdParamSchema,
  createCollaborationFeedbackSchema,
  createCollaborationSessionSchema,
  respondSessionSchema,
  sessionIdParamSchema,
  updateCollaborationStatusSchema,
} from '../validators/collaborationLifecycle';
import {
  blockedUserIdParamSchema,
  createBlockSchema,
  createPeerMatchSchema,
  createPeerRequestSchema,
  matchIdParamSchema,
  requestIdParamSchema,
  respondPeerMatchSchema,
  studentIdParamSchema,
  updatePeerRequestStatusSchema,
  upsertPeerProfileSchema,
} from '../validators/peerConnect';

const router = Router();

router.use(requireAuth);

// Literal routes MUST be registered BEFORE GET /:studentId
router.get('/profile', peerConnectController.getProfile);
router.put(
  '/profile',
  requireRole('STUDENT'),
  validateBody(upsertPeerProfileSchema),
  peerConnectController.putProfile
);

router.post(
  '/blocks',
  requireRole('STUDENT'),
  validateBody(createBlockSchema),
  peerConnectController.postBlock
);
router.delete(
  '/blocks/:blockedUserId',
  requireRole('STUDENT'),
  validateParams(blockedUserIdParamSchema),
  peerConnectController.deleteBlock
);

router.post(
  '/requests',
  requireRole('STUDENT'),
  validateBody(createPeerRequestSchema),
  peerConnectController.postRequest
);
router.get('/requests', peerConnectController.getRequests);
router.patch(
  '/requests/:requestId',
  requireRole('STUDENT'),
  validate({
    params: requestIdParamSchema,
    body: updatePeerRequestStatusSchema,
  }),
  peerConnectController.patchRequest
);

router.get(
  '/recommendations/:requestId',
  validateParams(requestIdParamSchema),
  peerConnectController.getRecommendations
);

router.get(
  '/teaching-opportunities',
  peerConnectController.getTeachingOpportunities
);

router.post(
  '/matches',
  requireRole('STUDENT'),
  validateBody(createPeerMatchSchema),
  peerConnectController.postMatch
);
router.get('/matches', peerConnectController.getMatches);
router.get(
  '/matches/:id',
  validateParams(matchIdParamSchema),
  peerConnectController.getMatchById
);
router.patch(
  '/matches/:id',
  requireRole('STUDENT'),
  validate({
    params: matchIdParamSchema,
    body: respondPeerMatchSchema,
  }),
  peerConnectController.patchMatch
);
router.patch(
  '/matches/:id/status',
  requireRole('STUDENT'),
  validate({
    params: matchIdParamSchema,
    body: respondPeerMatchSchema,
  }),
  peerConnectController.patchMatch
);

router.get('/collaborations', collaborationController.getCollaborations);
router.get(
  '/collaborations/:id',
  validateParams(collaborationIdParamSchema),
  collaborationController.getCollaborationById
);
router.patch(
  '/collaborations/:id',
  requireRole('STUDENT'),
  validate({
    params: collaborationIdParamSchema,
    body: updateCollaborationStatusSchema,
  }),
  collaborationController.patchCollaboration
);
router.post(
  '/collaborations/:id/sessions',
  requireRole('STUDENT'),
  validate({
    params: collaborationIdParamSchema,
    body: createCollaborationSessionSchema,
  }),
  collaborationController.postCollaborationSession
);
router.post(
  '/collaborations/:id/feedback',
  requireRole('STUDENT'),
  validate({
    params: collaborationIdParamSchema,
    body: createCollaborationFeedbackSchema,
  }),
  collaborationController.postCollaborationFeedback
);

router.patch(
  '/sessions/:sessionId',
  requireRole('STUDENT'),
  validate({
    params: sessionIdParamSchema,
    body: respondSessionSchema,
  }),
  collaborationController.patchSession
);

// Dynamic studentId route MUST stay last
router.get(
  '/:studentId',
  validateParams(studentIdParamSchema),
  peerConnectController.getStudentProfile
);

export default router;
