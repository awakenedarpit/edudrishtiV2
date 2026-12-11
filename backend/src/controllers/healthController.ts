import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { checkDbHealth } from '../db/pool';
import { isS3Configured } from '../services/s3Service';
import { sendError, sendSuccess } from '../utils/response';

export async function getHealth(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const dbHealth = await checkDbHealth();
    const s3Configured = isS3Configured();

    if (!dbHealth.ok) {
      sendError(
        res,
        503,
        'DATABASE_UNAVAILABLE',
        dbHealth.error || 'Database health check failed.',
        {
          status: 'degraded',
          service: 'edudrishti-backend',
          database: 'disconnected',
          dbLatencyMs: dbHealth.latencyMs,
          s3Configured,
          s3Bucket: env.AWS_S3_BUCKET,
          cognitoPoolId: env.COGNITO_USER_POOL_ID,
        }
      );
      return;
    }

    sendSuccess(res, {
      status: 'ok',
      service: 'edudrishti-backend',
      database: 'connected',
      dbLatencyMs: dbHealth.latencyMs,
      s3Configured,
      s3Bucket: env.AWS_S3_BUCKET,
      cognitoPoolId: env.COGNITO_USER_POOL_ID,
    });
  } catch (err) {
    next(err);
  }
}
