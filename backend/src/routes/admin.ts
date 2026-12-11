import { Router } from 'express';
import * as adminController from '../controllers/adminController';
import {
  requireAuth,
  requirePermission,
  requireRole,
} from '../middleware/auth';
import { validate, validateBody, validateQuery } from '../middleware/validate';
import {
  auditLogsQuerySchema,
  createAdminSchema,
  createStudentSchema,
  listStudentsQuerySchema,
  updateAdminSchema,
  updateStudentSchema,
  userIdParamSchema,
} from '../validators/admin';

const router = Router();

router.use(requireAuth);

router.get(
  '/students',
  requirePermission('manage_students'),
  validateQuery(listStudentsQuerySchema),
  adminController.getStudents
);
router.post(
  '/students',
  requirePermission('manage_students'),
  validateBody(createStudentSchema),
  adminController.postStudent
);
router.patch(
  '/students/:userId',
  requirePermission('manage_students'),
  validate({ params: userIdParamSchema, body: updateStudentSchema }),
  adminController.patchStudent
);

router.get('/admins', requireRole('SUPER_ADMIN'), adminController.getAdmins);
router.post(
  '/admins',
  requireRole('SUPER_ADMIN'),
  validateBody(createAdminSchema),
  adminController.postAdmin
);
router.patch(
  '/admins/:userId',
  requireRole('SUPER_ADMIN'),
  validate({ params: userIdParamSchema, body: updateAdminSchema }),
  adminController.patchAdmin
);

router.get(
  '/audit-logs',
  requirePermission('view_audit_logs'),
  validateQuery(auditLogsQuerySchema),
  adminController.getAuditLogs
);

export default router;
