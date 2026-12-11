import { Router } from 'express';
import * as dashboardController from '../controllers/dashboardController';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();

router.use(requireAuth);

router.get(
  '/admin',
  requireRole('SUPER_ADMIN', 'ADMIN'),
  dashboardController.getAdminDashboard
);
router.get('/student', dashboardController.getStudentDashboard);

export default router;
