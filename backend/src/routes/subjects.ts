import { Router } from 'express';
import * as academicsController from '../controllers/academicsController';
import { requireAuth, requirePermission } from '../middleware/auth';
import {
  validate,
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate';
import {
  createSubjectSchema,
  idParamSchema,
  listSubjectsQuerySchema,
  updateSubjectSchema,
} from '../validators/academics';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  validateQuery(listSubjectsQuerySchema),
  academicsController.getSubjects
);
router.get(
  '/:id',
  validateParams(idParamSchema),
  academicsController.getSubjectById
);
router.post(
  '/',
  requirePermission('manage_academics'),
  validateBody(createSubjectSchema),
  academicsController.postSubject
);
router.put(
  '/:id',
  requirePermission('manage_academics'),
  validate({ params: idParamSchema, body: updateSubjectSchema }),
  academicsController.patchSubject
);
router.patch(
  '/:id',
  requirePermission('manage_academics'),
  validate({ params: idParamSchema, body: updateSubjectSchema }),
  academicsController.patchSubject
);
router.delete(
  '/:id',
  requirePermission('manage_academics'),
  validateParams(idParamSchema),
  academicsController.deleteSubject
);

export default router;
