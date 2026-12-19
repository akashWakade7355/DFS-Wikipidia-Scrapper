import express from 'express';
import { createRunRouter } from './routes/run-routes.js';
import { LocalSessionManager } from './services/local-session-manager.js';
import { SearchManager } from './services/search-manager.js';

export interface AppDependencies {
  manager?: SearchManager;
  sessions?: LocalSessionManager;
}

export function createApp(dependencies: AppDependencies = {}) {
  const app = express();
  const manager = dependencies.manager ?? new SearchManager();
  const sessions = dependencies.sessions ?? new LocalSessionManager();

  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.get('/api/health', (_request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.json({ status: 'ok', ...manager.getProviderConfiguration() });
  });
  app.use('/api', createRunRouter(manager, sessions));

  return app;
}

export const app = createApp();
