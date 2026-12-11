import cors from 'cors';
import express, { type Express, type Router } from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import * as healthController from './controllers/healthController';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createV1Router } from './routes';
import { requestLoggerMiddleware } from './utils/logger';

export function createApp(mountRoutes?: (v1Router: Router) => void): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.trim().replace(/\/+$/, '');
        if (env.ALLOWED_ORIGINS.includes(normalized)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(requestLoggerMiddleware);

  app.get('/health', healthController.getHealth);
  app.use('/api/v1', createV1Router(mountRoutes));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();
export default app;
