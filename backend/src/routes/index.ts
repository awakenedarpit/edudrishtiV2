import { Router } from 'express';
import * as healthController from '../controllers/healthController';
import { blockPublicRegistration } from '../middleware/auth';
import academicsRouter from './academics';
import adminRouter from './admin';
import authRouter from './auth';
import dashboardRouter from './dashboard';
import filesRouter from './files';
import groupsRouter from './groups';
import learningOpportunitiesRouter from './learningOpportunities';
import notesPoolRouter from './notesPool';
import notificationsRouter from './notifications';
import peerRouter from './peer';
import peerLearningRouter from './peerLearning';
import pyqsRouter from './pyqs';
import resourcesRouter from './resources';
import subjectsRouter from './subjects';
import usersRouter from './users';

const router = Router();

router.get('/health', healthController.getHealth);
router.post('/register', blockPublicRegistration);
router.post('/signup', blockPublicRegistration);

router.use('/auth', authRouter);
router.use('/users', usersRouter);
router.use('/admin', adminRouter);
router.use('/academics', academicsRouter);
router.use('/subjects', subjectsRouter);
router.use('/groups', groupsRouter);
router.use('/study-groups', groupsRouter);
router.use('/files', filesRouter);
router.use('/pyqs', pyqsRouter);
router.use('/resources', resourcesRouter);
router.use('/notes-pool', notesPoolRouter);
router.use('/notifications', notificationsRouter);
router.use('/dashboard', dashboardRouter);
router.use('/peer', peerRouter);
router.use('/learning-opportunities', learningOpportunitiesRouter);
router.use('/', peerLearningRouter);

export default router;
