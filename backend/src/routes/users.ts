import { Router } from 'express';
import * as authController from '../controllers/authController';
import { requireAuth } from '../middleware/auth';
import { validateQuery } from '../middleware/validate';
import { meQuerySchema } from '../validators/auth';

const router = Router();

router.get(
  '/me',
  requireAuth,
  validateQuery(meQuerySchema),
  authController.getMe
);

export default router;
