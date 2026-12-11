import { createApp } from '../app';
import { mountAcademicsVaultRoutes } from '../routes';
import { createLambdaHandler } from './adapter';

const app = createApp((v1Router) => {
  mountAcademicsVaultRoutes(v1Router);
});

export const handler = createLambdaHandler(app);
