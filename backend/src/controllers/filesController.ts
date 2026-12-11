import type { NextFunction, Request, Response } from 'express';
import * as filesService from '../services/filesService';
import type { FileCategory } from '../services/s3Service';
import { sendCreated, sendError, sendSuccess } from '../utils/response';

export async function listFiles(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const q = (req.validated?.query ?? req.query) as {
      category?: string;
      groupId?: string;
      uploadedBy?: string;
      branch?: string;
      semester?: number;
      subject?: string;
      subjectId?: string;
      subjectCode?: string;
      academicYear?: string;
      approvalStatus?: 'PENDING' | 'APPROVED' | 'REJECTED';
      search?: string;
      page?: number;
      limit?: number;
    };
    const result = await filesService.listFiles(req.auth.user, q);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postUploadUrl(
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
      category: FileCategory;
      fileName: string;
      contentType: string;
      fileSizeBytes?: number;
      checksumSha256?: string;
      academicYear?: string;
      branch?: string;
      semester?: number;
      subjectId?: string;
      subjectName?: string;
      subjectCode?: string;
      examType?: string;
      groupId?: string;
    };
    const result = await filesService.requestUploadUrl(req.auth.user, body);
    sendCreated(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postConfirmUpload(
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
      intentId?: string;
      documentId?: string;
      objectKey?: string;
      checksumSha256?: string;
      approvalStatus?: 'PENDING' | 'APPROVED';
      title?: string;
      description?: string;
      summary?: string;
      academicYear?: string;
      branch?: string;
      branchId?: string;
      semester?: number;
      semesterId?: string;
      subject?: string;
      subjectId?: string;
      subjectCode?: string;
      examType?: 'Mid-Semester' | 'End-Semester' | 'Supplementary' | 'Quiz';
      resourceType?: 'Notes' | 'PDF Guide' | 'Lab Manual' | 'Question Bank';
      tags?: string[];
      groupId?: string;
    };
    const result = await filesService.confirmUpload(req.auth.user, body);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function postCleanupAbandoned(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) {
      sendError(res, 401, 'UNAUTHORIZED', 'Authentication is required.');
      return;
    }
    const body = (req.validated?.body ?? req.body ?? {}) as { maxRows?: number };
    const result = await filesService.cleanupAbandonedUploads({
      maxRows: body.maxRows ?? 100,
      actor: req.auth.user,
    });
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function getFile(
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
    const document = await filesService.getFileById(req.auth.user, id);
    sendSuccess(res, { document });
  } catch (err) {
    next(err);
  }
}

export async function getFileDownload(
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
    const result = await filesService.getFileDownloadUrl(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

export async function patchFileApproval(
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
    const { approvalStatus } = (req.validated?.body ?? req.body) as {
      approvalStatus: 'APPROVED' | 'REJECTED';
    };
    const document = await filesService.updateFileApproval(
      req.auth.user,
      id,
      approvalStatus
    );
    sendSuccess(res, { document });
  } catch (err) {
    next(err);
  }
}

export async function deleteFile(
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
    const result = await filesService.deleteFileById(req.auth.user, id);
    sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}
