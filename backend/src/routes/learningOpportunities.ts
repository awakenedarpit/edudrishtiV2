import { Router } from 'express';
import * as learningOpportunitiesController from '../controllers/learningOpportunitiesController';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  validate,
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate';
import {
  createLearningOpportunitySchema,
  listLearningOpportunitiesQuerySchema,
  listSubjectTopicsQuerySchema,
  opportunityIdParamSchema,
  updateLearningOpportunitySchema,
  updateLearningOpportunityStatusSchema,
} from '../validators/learningOpportunities';

const router = Router();

router.use(requireAuth);

// Literal routes MUST be registered BEFORE GET /:id
router.get(
  '/topics',
  validateQuery(listSubjectTopicsQuerySchema),
  learningOpportunitiesController.getTopics
);

router.get(
  '/',
  validateQuery(listLearningOpportunitiesQuerySchema),
  learningOpportunitiesController.listOpportunities
);

router.post(
  '/',
  requireRole('STUDENT'),
  validateBody(createLearningOpportunitySchema),
  learningOpportunitiesController.createOpportunity
);

router.get(
  '/:id',
  validateParams(opportunityIdParamSchema),
  learningOpportunitiesController.getOpportunityById
);

router.put(
  '/:id',
  requireRole('STUDENT'),
  validate({
    params: opportunityIdParamSchema,
    body: updateLearningOpportunitySchema,
  }),
  learningOpportunitiesController.updateOpportunity
);

router.patch(
  '/:id/status',
  requireRole('STUDENT'),
  validate({
    params: opportunityIdParamSchema,
    body: updateLearningOpportunityStatusSchema,
  }),
  learningOpportunitiesController.updateOpportunityStatus
);

router.get(
  '/:id/recommendations',
  validateParams(opportunityIdParamSchema),
  learningOpportunitiesController.getRecommendations
);

export default router;
