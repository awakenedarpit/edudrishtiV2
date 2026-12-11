import { Router } from 'express';
import * as vaultController from '../controllers/vaultController';
import { requireAuth, requirePermission } from '../middleware/auth';
import {
  validate,
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate';
import {
  createPyqSchema,
  fileIdParamSchema,
  listPyqsQuerySchema,
  updatePyqSchema,
  vaultUploadUrlSchema,
} from '../validators/files';

const router = Router();

router.use(requireAuth);

router.get('/', validateQuery(listPyqsQuerySchema), vaultController.getPyqs);
router.post(
  '/upload-url',
  requirePermission('manage_pyqs'),
  validateBody(vaultUploadUrlSchema),
  vaultController.postPyqUploadUrl
);
router.post(
  '/',
  requirePermission('manage_pyqs'),
  validateBody(createPyqSchema),
  vaultController.postPyq
);
router.patch(
  '/:id',
  requirePermission('manage_pyqs'),
  validate({ params: fileIdParamSchema, body: updatePyqSchema }),
  vaultController.patchPyq
);
router.delete(
  '/:id',
  requirePermission('manage_pyqs'),
  validateParams(fileIdParamSchema),
  vaultController.deletePyq
);
router.get(
  '/:id/download-url',
  validateParams(fileIdParamSchema),
  vaultController.getPyqDownloadUrl
);

export default router;
