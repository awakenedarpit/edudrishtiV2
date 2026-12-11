import type { NextFunction, Request, Response } from 'express';
import * as filesService from '../services/filesService';
import * as vaultService from '../services/vaultService';
import type { ExamType, ResourceType } from '../types';
import { sendCreated, sendError, sendSuccess } from '../utils/response';

// PYQs
export async function getPyqs(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const q = (req.validated?.query ?? req.query) as {
      year?: string;
      academicYear?: string;
      branch?: string;
      semester?: number;
      subject?: string;
      examType?: ExamType;
      search?: string;
    };
    const pyqs = await vaultService.listPyqs(q, req.auth?.user);
    sendSuccess(res, { pyqs, count: pyqs.length });
  } catch (err) {
    next(err);
  }
}

export async function postPyqUploadUrl(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as {
      fileName: string;
      contentType: string;
      fileSizeBytes?: number;
      branch?: string;
      semester?: number;
      academicYear?: string;
    };
    const result = await filesService.requestUploadUrl(req.auth.user, {
      ...body,
      category: 'pyqs',
    });
    sendCreated(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postPyq(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as {
      title: string;
      academicYear: string;
      branch: string;
      semester: number;
      subject: string;
      subjectId?: string;
      subjectCode: string;
      examType: ExamType;
      s3Key?: string;
      objectKey?: string;
      documentId?: string;
      fileName: string;
      fileSizeBytes?: number;
    };
    const pyq = await vaultService.createPyq(req.auth.user, body);
    sendCreated(res, { pyq });
  } catch (err) {
    next(err);
  }
}

export async function patchPyq(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const pyq = await vaultService.updatePyq(
      req.auth.user,
      id,
      (req.validated?.body ?? req.body) as Record<string, unknown>
    );
    sendSuccess(res, { pyq });
  } catch (err) {
    next(err);
  }
}

export async function deletePyq(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const result = await vaultService.deletePyq(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getPyqDownloadUrl(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const result = await vaultService.getPyqDownloadUrl(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

// Study Resources
export async function getResources(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const q = (req.validated?.query ?? req.query) as {
      branch?: string;
      semester?: number;
      subject?: string;
      resourceType?: ResourceType;
      search?: string;
    };
    const resources = await vaultService.listResources(q, req.auth?.user);
    sendSuccess(res, { resources, count: resources.length });
  } catch (err) {
    next(err);
  }
}

export async function getResourceById(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const resource = await vaultService.getResourceById(id, req.auth?.user);
    sendSuccess(res, { resource, document: resource.document });
  } catch (err) {
    next(err);
  }
}

export async function postResourceUploadUrl(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as {
      fileName: string;
      contentType: string;
      fileSizeBytes?: number;
      branch?: string;
      semester?: number;
      academicYear?: string;
    };
    const result = await filesService.requestUploadUrl(req.auth.user, {
      ...body,
      category: 'study-resources',
    });
    sendCreated(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postResource(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as {
      title: string;
      description?: string;
      resourceType: ResourceType;
      branch: string;
      semester: number;
      subject: string;
      subjectId?: string;
      subjectCode: string;
      s3Key?: string;
      objectKey?: string;
      documentId?: string;
      fileName: string;
      fileSizeBytes?: number;
    };
    const resource = await vaultService.createResource(req.auth.user, body);
    sendCreated(res, { resource });
  } catch (err) {
    next(err);
  }
}

export async function patchResource(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const resource = await vaultService.updateResource(
      req.auth.user,
      id,
      (req.validated?.body ?? req.body) as Record<string, unknown>
    );
    sendSuccess(res, { resource });
  } catch (err) {
    next(err);
  }
}

export async function deleteResource(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const result = await vaultService.deleteResource(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getResourceDownloadUrl(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const result = await vaultService.getResourceDownloadUrl(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

// Notes Pool
export async function getNotesPool(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const q = (req.validated?.query ?? req.query) as {
      branch?: string;
      semester?: number;
      subject?: string;
      tag?: string;
      search?: string;
    };
    const notes = await vaultService.listNotesPool(q, req.auth?.user);
    sendSuccess(res, { notes, count: notes.length });
  } catch (err) {
    next(err);
  }
}

export async function postNoteUploadUrl(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as {
      fileName: string;
      contentType: string;
      fileSizeBytes?: number;
      branch?: string;
      semester?: number;
      academicYear?: string;
    };
    const result = await filesService.requestUploadUrl(req.auth.user, {
      ...body,
      category: 'notes-pool',
    });
    sendCreated(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postNotePoolItem(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body) as {
      title: string;
      summary?: string;
      branch: string;
      semester: number;
      subject: string;
      subjectId?: string;
      subjectCode: string;
      tags?: string[];
      s3Key?: string;
      objectKey?: string;
      documentId?: string;
      fileName: string;
      fileSizeBytes?: number;
    };
    const note = await vaultService.createNotePoolItem(req.auth.user, body);
    sendCreated(res, { note });
  } catch (err) {
    next(err);
  }
}

export async function postUpvoteNote(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const note = await vaultService.upvoteNotePoolItem(id);
    sendSuccess(res, { note });
  } catch (err) {
    next(err);
  }
}

export async function deleteNotePoolItem(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const result = await vaultService.deleteNotePoolItem(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getNoteDownloadUrl(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const { id } = (req.validated?.params ?? req.params) as { id: string };
    const result = await vaultService.getNoteDownloadUrl(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}
