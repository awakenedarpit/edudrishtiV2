import { Router } from 'express';
import * as peerConnectController from '../controllers/peerConnectController';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  validate,
  validateBody,
  validateParams,
} from '../middleware/validate';
import {
  createPeerMatchSchema,
  matchIdParamSchema,
  respondPeerMatchSchema,
} from '../validators/peerConnect';

const router = Router();

router.use(requireAuth);

router.get('/', peerConnectController.getMatches);
router.post(
  '/',
  requireRole('STUDENT'),
  validateBody(createPeerMatchSchema),
  peerConnectController.postMatch
);
router.get(
  '/:id',
  validateParams(matchIdParamSchema),
  peerConnectController.getMatchById
);
router.patch(
  '/:id/status',
  requireRole('STUDENT'),
  validate({
    params: matchIdParamSchema,
    body: respondPeerMatchSchema,
  }),
  peerConnectController.patchMatch
);

export default router;
