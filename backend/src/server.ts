import http from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { closePool } from './db/pool';
import { logger } from './utils/logger';

const app = createApp();
const server = http.createServer(app);

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  logger.info('SERVER_SHUTDOWN_START', `Received ${signal}; shutting down gracefully.`);

  await new Promise<void>((resolve) => {
    server.close((err) => {
      if (err) {
        logger.warn('SERVER_CLOSE_WARN', 'Error closing HTTP server', {
          meta: { error: err.message },
        });
      }
      resolve();
    });
  });

  await closePool();
  logger.info('SERVER_SHUTDOWN_COMPLETE', 'HTTP server and Neon pool closed cleanly.');
  process.exit(0);
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

server.listen(env.PORT, () => {
  logger.info(
    'SERVER_STARTED',
    `EduDrishti API v1 server listening on port ${env.PORT}`,
    {
      meta: {
        port: env.PORT,
        nodeEnv: env.NODE_ENV,
        s3Bucket: env.AWS_S3_BUCKET,
        cognitoPoolId: env.COGNITO_USER_POOL_ID,
      },
    }
  );
});
