import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app.js';

describe('health endpoint', () => {
  it('returns an explicit healthy status', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'ok',
      liveEnabled: false,
      liveOperationalLimits: {
        maxRequests: 100,
        minRequestIntervalMs: 1_000,
        maxRunDurationMs: 180_000,
      },
    });
  });
});
