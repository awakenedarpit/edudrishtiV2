import type { NextFunction, Request, Response } from 'express';
import * as groupsService from '../services/groupsService';
import type { GroupJoinPolicy, StudyMode } from '../types';
import { sendCreated, sendError, sendSuccess } from '../utils/response';

interface ListGroupsQuery {
  scope?: groupsService.GroupScope;
  status?: groupsService.GroupStatusFilter;
  joinPolicy?: GroupJoinPolicy;
  branch?: string;
  semester?: number;
  subject?: string;
  studyMode?: StudyMode;
  search?: string;
}

function listGroupsWithScope(overrideScope?: groupsService.GroupScope) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.auth) {
        sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
        return;
      }
      const q = (req.validated?.query ?? req.query) as ListGroupsQuery;
      const groups = await groupsService.listGroups(
        {
          ...q,
          ...(overrideScope ? { scope: overrideScope } : {}),
        },
        req.auth.user.id
      );
      sendSuccess(res, { groups, count: groups.length });
    } catch (err) {
      next(err);
    }
  };
}

export const getGroups = listGroupsWithScope();
export const getCreatedGroups = listGroupsWithScope('created');
export const getJoinedGroups = listGroupsWithScope('joined');

export async function getGroup(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { groupId } = (req.validated?.params ?? req.params) as {
      groupId: string;
    };
    const group = await groupsService.getGroupById(groupId, req.auth.user);
    sendSuccess(res, {
      group,
      members: group.members ?? [],
      joinRequests: group.joinRequests ?? [],
    });
  } catch (err) {
    next(err);
  }
}

export async function getGroupMembers(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { groupId } = (req.validated?.params ?? req.params) as {
      groupId: string;
    };
    const members = await groupsService.listGroupMembers(groupId);
    sendSuccess(res, {
      members,
      memberships: members,
      count: members.length,
    });
  } catch (err) {
    next(err);
  }
}

export async function postGroup(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as Parameters<
      typeof groupsService.createGroup
    >[1];
    const group = await groupsService.createGroup(req.auth.user, body);
    sendCreated(res, { group });
  } catch (err) {
    next(err);
  }
}

export async function patchGroup(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { groupId } = (req.validated?.params ?? req.params) as {
      groupId: string;
    };
    const body = (req.validated?.body ?? req.body) as Parameters<
      typeof groupsService.updateGroup
    >[2];
    const group = await groupsService.updateGroup(req.auth.user, groupId, body);
    sendSuccess(res, { group });
  } catch (err) {
    next(err);
  }
}

export async function postArchiveGroup(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { groupId } = (req.validated?.params ?? req.params) as {
      groupId: string;
    };
    const result = await groupsService.archiveGroup(req.auth.user, groupId);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function deleteGroup(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { groupId } = (req.validated?.params ?? req.params) as {
      groupId: string;
    };
    const q = (req.validated?.query ?? req.query) as { archive?: boolean | string };
    const archive = q.archive === true || q.archive === 'true';
    const result = await groupsService.deleteGroup(req.auth.user, groupId, {
      archive,
    });
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postJoinGroup(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { groupId } = (req.validated?.params ?? req.params) as {
      groupId: string;
    };
    const result = await groupsService.joinGroup(req.auth.user, groupId);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postLeaveGroup(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { groupId } = (req.validated?.params ?? req.params) as {
      groupId: string;
    };
    const result = await groupsService.leaveGroup(req.auth.user, groupId);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function deleteGroupMember(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { groupId, userId } = (req.validated?.params ?? req.params) as {
      groupId: string;
      userId: string;
    };
    const result = await groupsService.removeGroupMember(
      req.auth.user,
      groupId,
      userId
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getJoinRequests(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { groupId } = (req.validated?.params ?? req.params) as {
      groupId: string;
    };
    const joinRequests = await groupsService.listJoinRequests(
      req.auth.user,
      groupId
    );
    sendSuccess(res, { joinRequests });
  } catch (err) {
    next(err);
  }
}

export async function postJoinRequest(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { groupId } = (req.validated?.params ?? req.params) as {
      groupId: string;
    };
    const { message } = (req.validated?.body ?? req.body ?? {}) as {
      message?: string;
    };
    const joinRequest = await groupsService.createJoinRequest(
      req.auth.user,
      groupId,
      message ?? ''
    );
    sendCreated(res, { joinRequest });
  } catch (err) {
    next(err);
  }
}

export async function patchJoinRequest(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { groupId, requestId } = (req.validated?.params ?? req.params) as {
      groupId: string;
      requestId: string;
    };
    const { status } = (req.validated?.body ?? req.body) as {
      status: 'APPROVED' | 'REJECTED';
    };
    const result = await groupsService.reviewJoinRequest(
      req.auth.user,
      groupId,
      requestId,
      status
    );
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}
