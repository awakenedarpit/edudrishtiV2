import { createApp } from '../app';
import { createLambdaHandler } from './adapter';

const app = createApp();

export const handler = createLambdaHandler(app);
