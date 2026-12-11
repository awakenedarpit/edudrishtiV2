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
  createResourceSchema,
  fileIdParamSchema,
  listResourcesQuerySchema,
  updateResourceSchema,
  vaultUploadUrlSchema,
} from '../validators/files';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  validateQuery(listResourcesQuerySchema),
  vaultController.getResources
);
router.get(
  '/:id',
  validateParams(fileIdParamSchema),
  vaultController.getResourceById
);
router.post(
  '/upload-url',
  requirePermission('manage_resources'),
  validateBody(vaultUploadUrlSchema),
  vaultController.postResourceUploadUrl
);
router.post(
  '/',
  requirePermission('manage_resources'),
  validateBody(createResourceSchema),
  vaultController.postResource
);
router.patch(
  '/:id',
  requirePermission('manage_resources'),
  validate({ params: fileIdParamSchema, body: updateResourceSchema }),
  vaultController.patchResource
);
router.delete(
  '/:id',
  requirePermission('manage_resources'),
  validateParams(fileIdParamSchema),
  vaultController.deleteResource
);
router.get(
  '/:id/download-url',
  validateParams(fileIdParamSchema),
  vaultController.getResourceDownloadUrl
);

export default router;
