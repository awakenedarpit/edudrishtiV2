import { Router } from 'express';
import * as filesController from '../controllers/filesController';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  validate,
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate';
import {
  cleanupAbandonedSchema,
  confirmUploadSchema,
  fileIdParamSchema,
  listFilesQuerySchema,
  requestUploadUrlSchema,
  updateFileApprovalSchema,
} from '../validators/files';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  validateQuery(listFilesQuerySchema),
  filesController.listFiles
);
router.post(
  '/upload-url',
  validateBody(requestUploadUrlSchema),
  filesController.postUploadUrl
);
router.post(
  '/confirm-upload',
  validateBody(confirmUploadSchema),
  filesController.postConfirmUpload
);
router.post(
  '/cleanup-abandoned',
  requireRole('SUPER_ADMIN', 'ADMIN'),
  validateBody(cleanupAbandonedSchema),
  filesController.postCleanupAbandoned
);
router.get(
  '/:id',
  validateParams(fileIdParamSchema),
  filesController.getFile
);
router.get(
  '/:id/download',
  validateParams(fileIdParamSchema),
  filesController.getFileDownload
);
router.patch(
  '/:id/approval',
  validate({ params: fileIdParamSchema, body: updateFileApprovalSchema }),
  filesController.patchFileApproval
);
router.delete(
  '/:id',
  validateParams(fileIdParamSchema),
  filesController.deleteFile
);

export default router;
