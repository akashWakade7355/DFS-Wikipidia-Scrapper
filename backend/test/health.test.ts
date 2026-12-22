import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app, createApp } from '../src/app.js';

describe('health endpoint', () => {
  it('returns an explicit healthy status', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'ok',
      liveEnabled: false,
      kiwixEnabled: false,
      kiwixSnapshotVersion: null,
      liveOperationalLimits: {
        maxRequests: 100,
        minRequestIntervalMs: 1_000,
        maxRunDurationMs: 180_000,
      },
    });
  });

  it('serves the built frontend and same-origin API fallback from Express', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'wikipath-frontend-'));
    mkdirSync(join(directory, 'assets'));
    writeFileSync(join(directory, 'index.html'), '<main>WikiPath build</main>');
    writeFileSync(
      join(directory, 'assets', 'app.js'),
      'globalThis.ready=true;',
    );

    try {
      const productionApp = createApp({ frontendDirectory: directory });
      const home = await request(productionApp).get('/');
      const route = await request(productionApp).get('/search');
      const asset = await request(productionApp).get('/assets/app.js');
      const health = await request(productionApp).get('/api/health');

      expect(home.status).toBe(200);
      expect(home.text).toContain('WikiPath build');
      expect(route.status).toBe(200);
      expect(route.text).toContain('WikiPath build');
      expect(asset.status).toBe(200);
      expect(asset.text).toContain('globalThis.ready');
      expect(health.status).toBe(200);
      expect(health.body.status).toBe('ok');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
