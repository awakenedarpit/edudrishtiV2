import type { Response } from 'express';

export interface ApiSuccessResponse<T = unknown> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorResponse {
  success: false;
  code: string;
  error: string;
  details?: unknown;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  statusCode = 200,
  meta?: Record<string, unknown>
): Response<ApiSuccessResponse<T>> {
  const payload: ApiSuccessResponse<T> = {
    success: true,
    data,
    ...(meta !== undefined ? { meta } : {}),
  };
  return res.status(statusCode).json(payload);
}

export function sendCreated<T>(
  res: Response,
  data: T,
  meta?: Record<string, unknown>
): Response<ApiSuccessResponse<T>> {
  return sendSuccess(res, data, 201, meta);
}

export function sendPaginated<T>(
  res: Response,
  data: T[],
  pagination: { page: number; limit: number; total: number },
  extraMeta?: Record<string, unknown>
): Response<ApiSuccessResponse<T[]>> {
  const totalPages = Math.max(1, Math.ceil(pagination.total / Math.max(1, pagination.limit)));
  return sendSuccess(res, data, 200, {
    page: pagination.page,
    limit: pagination.limit,
    total: pagination.total,
    totalPages,
    ...extraMeta,
  });
}

export function sendError(
  res: Response,
  statusCode: number,
  code: string,
  error: string,
  details?: unknown
): Response<ApiErrorResponse> {
  const payload: ApiErrorResponse = {
    success: false,
    code,
    error,
    ...(details !== undefined ? { details } : {}),
  };
  return res.status(statusCode).json(payload);
}
