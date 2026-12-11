import { createApp } from '../app';
import { mountPeerMatchingApiRoutes } from '../routes';
import { createLambdaHandler } from './adapter';

const app = createApp((v1Router) => {
  mountPeerMatchingApiRoutes(v1Router);
});

export const handler = createLambdaHandler(app);
