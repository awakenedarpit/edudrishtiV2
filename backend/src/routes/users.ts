import { Router } from 'express';
import * as adminController from '../controllers/adminController';
import * as authController from '../controllers/authController';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  validate,
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate';
import {
  createUserSchema,
  listUsersQuerySchema,
  updateUserStatusSchema,
  userParamIdSchema,
} from '../validators/admin';
import { meQuerySchema } from '../validators/auth';

const router = Router();

router.use(requireAuth);

// Literal route MUST stay before /:id
router.get('/me', validateQuery(meQuerySchema), authController.getMe);

router.get(
  '/',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  validateQuery(listUsersQuerySchema),
  adminController.getUsers
);
router.post(
  '/',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  validateBody(createUserSchema),
  adminController.postUser
);
router.get(
  '/:id',
  validateParams(userParamIdSchema),
  adminController.getUserById
);
router.patch(
  '/:id/status',
  requireRole('ADMIN', 'SUPER_ADMIN'),
  validate({ params: userParamIdSchema, body: updateUserStatusSchema }),
  adminController.patchUserStatus
);

export default router;
