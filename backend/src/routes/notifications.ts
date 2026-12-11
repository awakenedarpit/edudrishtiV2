import { Router } from 'express';
import * as notificationsController from '../controllers/notificationsController';
import { requireAuth } from '../middleware/auth';
import { validateBody, validateParams, validateQuery } from '../middleware/validate';
import {
  listNotificationsQuerySchema,
  notificationIdParamSchema,
  updateNotificationPreferencesSchema,
} from '../validators/collaboration';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  validateQuery(listNotificationsQuerySchema),
  notificationsController.getNotifications
);
router.get('/unread-count', notificationsController.getUnreadCount);
router.get('/preferences', notificationsController.getNotificationPreferences);
router.patch(
  '/preferences',
  validateBody(updateNotificationPreferencesSchema),
  notificationsController.patchNotificationPreferences
);
router.patch('/read-all', notificationsController.patchReadAllNotifications);
router.post('/read-all', notificationsController.patchReadAllNotifications);
router.patch(
  '/:id/read',
  validateParams(notificationIdParamSchema),
  notificationsController.patchNotificationRead
);
router.delete(
  '/:id',
  validateParams(notificationIdParamSchema),
  notificationsController.deleteNotification
);

export default router;
