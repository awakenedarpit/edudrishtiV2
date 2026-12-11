import { Router } from 'express';
import * as groupsController from '../controllers/groupsController';
import { requireAuth } from '../middleware/auth';
import {
  validate,
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate';
import {
  createGroupSchema,
  createJoinRequestSchema,
  deleteGroupQuerySchema,
  groupIdParamSchema,
  groupMemberParamsSchema,
  joinRequestParamsSchema,
  listGroupsQuerySchema,
  reviewJoinRequestSchema,
  updateGroupSchema,
} from '../validators/groups';

const router = Router();

router.use(requireAuth);

router.get('/', validateQuery(listGroupsQuerySchema), groupsController.getGroups);
router.get(
  '/created',
  validateQuery(listGroupsQuerySchema),
  groupsController.getCreatedGroups
);
router.get(
  '/joined',
  validateQuery(listGroupsQuerySchema),
  groupsController.getJoinedGroups
);
router.get(
  '/my',
  validateQuery(listGroupsQuerySchema),
  groupsController.getJoinedGroups
);

router.get(
  '/:groupId',
  validateParams(groupIdParamSchema),
  groupsController.getGroup
);
router.get(
  '/:groupId/members',
  validateParams(groupIdParamSchema),
  groupsController.getGroupMembers
);
router.get(
  '/:groupId/memberships',
  validateParams(groupIdParamSchema),
  groupsController.getGroupMembers
);
router.delete(
  '/:groupId/members/:userId',
  validateParams(groupMemberParamsSchema),
  groupsController.deleteGroupMember
);

router.post('/', validateBody(createGroupSchema), groupsController.postGroup);
router.put(
  '/:groupId',
  validate({ params: groupIdParamSchema, body: updateGroupSchema }),
  groupsController.patchGroup
);
router.patch(
  '/:groupId',
  validate({ params: groupIdParamSchema, body: updateGroupSchema }),
  groupsController.patchGroup
);
router.post(
  '/:groupId/archive',
  validateParams(groupIdParamSchema),
  groupsController.postArchiveGroup
);
router.delete(
  '/:groupId',
  validate({ params: groupIdParamSchema, query: deleteGroupQuerySchema }),
  groupsController.deleteGroup
);

router.post(
  '/:groupId/join',
  validateParams(groupIdParamSchema),
  groupsController.postJoinGroup
);
router.post(
  '/:groupId/leave',
  validateParams(groupIdParamSchema),
  groupsController.postLeaveGroup
);

router.get(
  '/:groupId/join-requests',
  validateParams(groupIdParamSchema),
  groupsController.getJoinRequests
);
router.post(
  '/:groupId/join-requests',
  validate({ params: groupIdParamSchema, body: createJoinRequestSchema }),
  groupsController.postJoinRequest
);
router.put(
  '/:groupId/join-requests/:requestId',
  validate({ params: joinRequestParamsSchema, body: reviewJoinRequestSchema }),
  groupsController.patchJoinRequest
);
router.patch(
  '/:groupId/join-requests/:requestId',
  validate({ params: joinRequestParamsSchema, body: reviewJoinRequestSchema }),
  groupsController.patchJoinRequest
);

export default router;
