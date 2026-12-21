import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createRunRouter } from './routes/run-routes.js';
import { LocalSessionManager } from './services/local-session-manager.js';
import { SearchManager } from './services/search-manager.js';

export interface AppDependencies {
  manager?: SearchManager;
  sessions?: LocalSessionManager;
  frontendDirectory?: string;
}

export function createApp(dependencies: AppDependencies = {}) {
  const app = express();
  const manager = dependencies.manager ?? new SearchManager();
  const sessions = dependencies.sessions ?? new LocalSessionManager();
  app.locals['searchManager'] = manager;

  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.get('/api/health', (_request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.json({ status: 'ok', ...manager.getProviderConfiguration() });
  });
  app.use('/api', createRunRouter(manager, sessions));

  const frontendDirectory =
    dependencies.frontendDirectory ??
    fileURLToPath(new URL('../../frontend/dist/', import.meta.url));
  const frontendIndex = join(frontendDirectory, 'index.html');
  if (existsSync(frontendIndex)) {
    app.use(express.static(frontendDirectory, { index: false }));
    app.use((request, response, next) => {
      if (
        request.method !== 'GET' ||
        request.path === '/api' ||
        request.path.startsWith('/api/') ||
        request.path.split('/').some((segment) => segment.includes('.')) ||
        !request.accepts('html')
      ) {
        next();
        return;
      }
      response.sendFile(frontendIndex, (error) => {
        if (error) next(error);
      });
    });
  }

  return app;
}

export const app = createApp();
