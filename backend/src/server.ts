import { app } from './app.js';
import type { SearchManager } from './services/search-manager.js';

const host = process.env['HOST'] ?? '127.0.0.1';
const port = Number(process.env['PORT'] ?? '3001');
const server = app.listen(port, host, () => {
  process.stdout.write(`WikiPath API listening on http://${host}:${port}\n`);
});

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  const manager = app.locals['searchManager'] as SearchManager | undefined;
  await manager?.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
};

process.once('SIGINT', () => {
  void shutdown();
});
process.once('SIGTERM', () => {
  void shutdown();
});
