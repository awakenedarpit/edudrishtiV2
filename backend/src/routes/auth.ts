import { Router } from 'express';
import * as authController from '../controllers/authController';
import { blockPublicRegistration, requireAuth } from '../middleware/auth';
import { validateBody, validateQuery } from '../middleware/validate';
import {
  changePasswordSchema,
  completeNewPasswordSchema,
  localLoginSchema,
  meQuerySchema,
  profileUpdateSchema,
} from '../validators/auth';

const router = Router();

router.post('/register', blockPublicRegistration);
router.post('/signup', blockPublicRegistration);

router.post(
  '/local-login',
  validateBody(localLoginSchema),
  authController.postLocalLogin
);
router.post(
  '/complete-new-password',
  validateBody(completeNewPasswordSchema),
  authController.postCompleteNewPassword
);
router.post(
  '/change-password',
  requireAuth,
  validateBody(changePasswordSchema),
  authController.postChangePassword
);
router.post('/logout', requireAuth, authController.postLogout);
router.get(
  '/me',
  requireAuth,
  validateQuery(meQuerySchema),
  authController.getMe
);
router.patch(
  '/profile',
  requireAuth,
  validateBody(profileUpdateSchema),
  authController.updateProfile
);
router.put(
  '/profile',
  requireAuth,
  validateBody(profileUpdateSchema),
  authController.updateProfile
);

export default router;
