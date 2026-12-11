import { Router } from 'express';
import * as vaultController from '../controllers/vaultController';
import { requireAuth } from '../middleware/auth';
import {
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate';
import {
  createNoteSchema,
  fileIdParamSchema,
  listNotesQuerySchema,
  vaultUploadUrlSchema,
} from '../validators/files';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  validateQuery(listNotesQuerySchema),
  vaultController.getNotesPool
);
router.post(
  '/upload-url',
  validateBody(vaultUploadUrlSchema),
  vaultController.postNoteUploadUrl
);
router.post(
  '/',
  validateBody(createNoteSchema),
  vaultController.postNotePoolItem
);
router.post(
  '/:id/upvote',
  validateParams(fileIdParamSchema),
  vaultController.postUpvoteNote
);
router.delete(
  '/:id',
  validateParams(fileIdParamSchema),
  vaultController.deleteNotePoolItem
);
router.get(
  '/:id/download-url',
  validateParams(fileIdParamSchema),
  vaultController.getNoteDownloadUrl
);

export default router;
