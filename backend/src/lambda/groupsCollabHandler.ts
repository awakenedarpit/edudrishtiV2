import { createApp } from '../app';
import { mountGroupsCollabRoutes } from '../routes';
import { createLambdaHandler } from './adapter';

const app = createApp((v1Router) => {
  mountGroupsCollabRoutes(v1Router);
});

export const handler = createLambdaHandler(app);
