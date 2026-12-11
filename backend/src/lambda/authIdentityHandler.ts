import { createApp } from '../app';
import { mountAuthIdentityRoutes } from '../routes';
import { createLambdaHandler } from './adapter';

const app = createApp((v1Router) => {
  mountAuthIdentityRoutes(v1Router);
});

export const handler = createLambdaHandler(app);
