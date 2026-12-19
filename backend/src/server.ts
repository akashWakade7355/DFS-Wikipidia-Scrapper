import { app } from './app.js';

const host = process.env['HOST'] ?? '127.0.0.1';
const port = Number(process.env['PORT'] ?? '3001');
app.listen(port, host, () => {
  process.stdout.write(`WikiPath API listening on http://${host}:${port}\n`);
});
