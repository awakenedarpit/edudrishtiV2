import { Router } from 'express';
import * as healthController from '../controllers/healthController';
import { blockPublicRegistration } from '../middleware/auth';
import academicsRouter from './academics';
import adminRouter from './admin';
import authRouter from './auth';
import chatRouter from './chat';
import dashboardRouter from './dashboard';
import filesRouter from './files';
import groupsRouter from './groups';
import learningOpportunitiesRouter from './learningOpportunities';
import notesPoolRouter from './notesPool';
import notificationsRouter from './notifications';
import peerRouter from './peer';
import peerLearningRouter from './peerLearning';
import peerMatchesRouter from './peerMatches';
import pyqsRouter from './pyqs';
import resourcesRouter from './resources';
import subjectsRouter from './subjects';
import tutorOnboardingRouter from './tutorOnboarding';
import usersRouter from './users';

export function mountAuthIdentityRoutes(
  router: Router,
  includeHealth = true
): Router {
  if (includeHealth) {
    router.get('/health', healthController.getHealth);
  }
  router.post('/register', blockPublicRegistration);
  router.post('/signup', blockPublicRegistration);
  router.use('/auth', authRouter);
  router.use('/users', usersRouter);
  router.use('/admin', adminRouter);
  return router;
}

export function mountAcademicsVaultRoutes(
  router: Router,
  includeHealth = true
): Router {
  if (includeHealth) {
    router.get('/health', healthController.getHealth);
  }
  router.use('/academics', academicsRouter);
  router.use('/subjects', subjectsRouter);
  router.use('/pyqs', pyqsRouter);
  router.use('/resources', resourcesRouter);
  router.use('/notes-pool', notesPoolRouter);
  router.use('/notes', notesPoolRouter);
  router.use('/files', filesRouter);
  return router;
}

export function mountGroupsCollabRoutes(
  router: Router,
  includeHealth = true
): Router {
  if (includeHealth) {
    router.get('/health', healthController.getHealth);
  }
  router.use('/groups', groupsRouter);
  router.use('/study-groups', groupsRouter);
  router.use('/dashboard', dashboardRouter);
  return router;
}

export function mountPeerMatchingApiRoutes(
  router: Router,
  includeHealth = true
): Router {
  if (includeHealth) {
    router.get('/health', healthController.getHealth);
  }
  router.use('/learning-opportunities', learningOpportunitiesRouter);
  router.use('/peer', peerRouter);
  router.use('/peer-matches', peerMatchesRouter);
  router.use('/notifications', notificationsRouter);
  router.use('/chat', chatRouter);
  router.use('/tutor-onboarding', tutorOnboardingRouter);
  router.use('/', peerLearningRouter);
  return router;
}

export function mountAllV1Routes(router: Router): Router {
  router.get('/health', healthController.getHealth);
  mountAuthIdentityRoutes(router, false);
  mountAcademicsVaultRoutes(router, false);
  mountGroupsCollabRoutes(router, false);
  mountPeerMatchingApiRoutes(router, false);
  return router;
}

export function createV1Router(
  mountRoutes: (v1Router: Router) => void = mountAllV1Routes
): Router {
  const router = Router();
  mountRoutes(router);
  return router;
}

export default createV1Router();
