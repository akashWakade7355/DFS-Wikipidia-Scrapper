import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { FixtureProvider } from '../src/providers/fixture-provider.js';
import { backtrackingFixture } from '../src/providers/fixtures.js';
import { createApp } from '../src/app.js';
import { InMemoryRunStore } from '../src/services/in-memory-run-store.js';
import { LocalSessionManager } from '../src/services/local-session-manager.js';
import { createFixtureSearchManager } from './search-manager-fixture.js';

const searchInput = {
  sourceUrl: 'https://en.wikipedia.org/wiki/Source',
  targetUrl: 'https://en.wikipedia.org/wiki/Destination',
  maxArticles: 5,
};

function sameOrigin<T extends { set: (name: string, value: string) => T }>(
  call: T,
): T {
  return call.set('Host', '127.0.0.1').set('Origin', 'http://127.0.0.1');
}

describe('run REST API', () => {
  it('starts a fixture run and exposes paged recorded results', async () => {
    const app = createApp({
      manager: createFixtureSearchManager(),
      sessions: new LocalSessionManager(),
    });
    const client = request.agent(app);
    const session = await client.get('/api/session').expect(200);
    const cookie = session.headers['set-cookie']?.[0] ?? '';
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');

    const start = await sameOrigin(client.post('/api/runs'))
      .send(searchInput)
      .expect(202);
    const jobId = start.body.job.jobId as string;
    expect(start.body.job.providerKind).toBe('fixture');
    expect(start.body.job).not.toHaveProperty('traversalMode');
    expect(start.body.job.state).toBe('validating');

    const summary = await client.get(`/api/runs/${jobId}`).expect(200);
    expect(summary.body.job.state).toBe('found');
    expect(summary.body.job.metrics.uniqueVisits).toBe(5);

    const tree = await client
      .get(`/api/runs/${jobId}/tree?limit=2`)
      .expect(200);
    expect(tree.body.totalCount).toBe(summary.body.job.metrics.uniqueVisits);
    expect(
      tree.body.items.map((node: { nodeId: string }) => node.nodeId),
    ).toEqual(['1', '2']);
    expect(tree.body.nextCursor).toBeTruthy();
    const root = tree.body.items[0] as { childCount: number };
    expect(root.childCount).toBe(2);
    const history = await client
      .get(`/api/runs/${jobId}/history?limit=2`)
      .expect(200);
    expect(history.body.items).toHaveLength(2);
    expect(history.body.totalCount).toBeGreaterThan(2);
    const resumedHistory = await client
      .get(`/api/runs/${jobId}/history?after=2&limit=2`)
      .expect(200);
    expect(
      resumedHistory.body.items.map(
        (event: { sequence: number }) => event.sequence,
      ),
    ).toEqual([3, 4]);
    expect(resumedHistory.body.latestSequence).toBeGreaterThan(4);
    const fullHistory = await client
      .get(`/api/runs/${jobId}/history?limit=200`)
      .expect(200);
    expect(
      fullHistory.body.items.some(
        (event: { kind: string }) => event.kind === 'branch_returned',
      ),
    ).toBe(true);
    const options = await client
      .get(`/api/runs/${jobId}/nodes/1/options?limit=2`)
      .expect(200);
    expect(options.body.totalCount).toBe(2);
    const path = await client
      .get(`/api/runs/${jobId}/path?limit=1`)
      .expect(200);
    expect(path.body.pathClickCount).toBe(2);
    expect(path.body.steps.items).toHaveLength(1);
    expect(path.body.steps.nextCursor).toBeTruthy();
    expect(path.body.steps.items[0]).toMatchObject({
      observedLabel: 'second branch',
      next: { title: 'Second branch' },
    });
    const events = await client.get(`/api/runs/${jobId}/events`).expect(200);
    expect(events.text).toContain('event: branch_returned');
    expect(events.text).toContain('event: run_finished');
  });

  it('rejects obsolete traversal-mode requests rather than silently running them', async () => {
    const app = createApp({
      manager: createFixtureSearchManager(),
      sessions: new LocalSessionManager(),
    });
    const client = request.agent(app);
    await client.get('/api/session').expect(200);

    await sameOrigin(client.post('/api/runs'))
      .send({ ...searchInput, traversalMode: 'strict' })
      .expect(400);
    await sameOrigin(client.post('/api/runs'))
      .send({ ...searchInput, traversalMode: 'guided' })
      .expect(400);
  });

  it('isolates runs by session and requires same-origin mutation headers', async () => {
    const app = createApp({ manager: createFixtureSearchManager() });
    const owner = request.agent(app);
    const stranger = request.agent(app);
    await owner.get('/api/session').expect(200);
    const start = await sameOrigin(owner.post('/api/runs'))
      .send(searchInput)
      .expect(202);
    const jobId = start.body.job.jobId as string;
    await stranger.get('/api/session').expect(200);
    await stranger.get(`/api/runs/${jobId}`).expect(403);

    await owner
      .post('/api/runs')
      .set('Host', '127.0.0.1')
      .set('Origin', 'https://attacker.example')
      .send(searchInput)
      .expect(403);
    await owner.post('/api/runs').send(searchInput).expect(403);
  });

  it('returns explicit input, identifier, page, path and unknown-route errors', async () => {
    const app = createApp({ manager: createFixtureSearchManager() });
    const client = request.agent(app);
    await sameOrigin(client.post('/api/runs'))
      .send({ sourceUrl: searchInput.sourceUrl })
      .expect(400)
      .expect(({ body }) => expect(body.code).toBe('invalid_input'));
    await sameOrigin(client.post('/api/runs'))
      .send({ ...searchInput, provider: 'fixture' })
      .expect(400)
      .expect(({ body }) => expect(body.code).toBe('invalid_input'));
    await client.get('/api/runs/invalid').expect(400);
    await client
      .get('/api/runs/00000000-0000-0000-0000-000000000000')
      .expect(404);
    await client.get('/api/unknown-route').expect(404);

    const start = await sameOrigin(client.post('/api/runs'))
      .send({ ...searchInput, maxArticles: 1 })
      .expect(202);
    const jobId = start.body.job.jobId as string;
    const summary = await client.get(`/api/runs/${jobId}`).expect(200);
    expect(summary.body.job.state).toBe('limit_reached');
    await client
      .get(`/api/runs/${jobId}/path`)
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('path_unavailable'));
    await client.get(`/api/runs/${jobId}/tree?limit=201`).expect(400);
  });

  it('bounds JSON requests and reports malformed or oversized bodies', async () => {
    const client = request.agent(
      createApp({ manager: createFixtureSearchManager() }),
    );
    await client
      .post('/api/runs')
      .set('Host', '127.0.0.1')
      .set('Origin', 'http://127.0.0.1')
      .set('Content-Type', 'application/json')
      .send('{"sourceUrl":')
      .expect(400)
      .expect(({ body }) => expect(body.code).toBe('invalid_request'));
    await sameOrigin(client.post('/api/runs'))
      .send({ sourceUrl: 'x'.repeat(12_000) })
      .expect(413)
      .expect(({ body }) => expect(body.code).toBe('resource_limit'));
  });

  it('cancels an owned active run and keeps its partial result inspectable', async () => {
    const manager = createFixtureSearchManager(
      () => new FixtureProvider(backtrackingFixture, { resolveDelayMs: 80 }),
    );
    const client = request.agent(createApp({ manager }));
    const start = await sameOrigin(client.post('/api/runs'))
      .send(searchInput)
      .expect(202);
    const jobId = start.body.job.jobId as string;
    const cancel = await sameOrigin(
      client.post(`/api/runs/${jobId}/cancel`),
    ).expect(200);
    expect(cancel.body.cancelled).toBe(true);
    const final = await client.get(`/api/runs/${jobId}`).expect(200);
    expect(final.body.job.state).toBe('cancelled');
    await client
      .get(`/api/runs/${jobId}/path`)
      .expect(409)
      .expect(({ body }) => expect(body.details.status).toBe('cancelled'));
    const history = await client.get(`/api/runs/${jobId}/history`).expect(200);
    expect(history.body.items.at(-1).status).toBe('cancelled');
  });

  it('reports fixture retrieval failures as incomplete over REST and SSE', async () => {
    const manager = createFixtureSearchManager(
      () =>
        new FixtureProvider(backtrackingFixture, {
          failures: {
            'page:3': {
              code: 'temporary_failure',
              message: 'fixture retrieval failure',
            },
          },
        }),
    );
    const client = request.agent(createApp({ manager }));
    const start = await sameOrigin(client.post('/api/runs'))
      .send(searchInput)
      .expect(202);
    const jobId = start.body.job.jobId as string;
    const summary = await client.get(`/api/runs/${jobId}`).expect(200);
    expect(summary.body.job.state).toBe('incomplete');
    expect(summary.body.job.metrics.uniqueVisits).toBe(4);
    const history = await client.get(`/api/runs/${jobId}/history`).expect(200);
    expect(
      history.body.items.some(
        (event: { kind: string }) => event.kind === 'retrieval_failed',
      ),
    ).toBe(true);
    const events = await client.get(`/api/runs/${jobId}/events`).expect(200);
    expect(events.text).toContain('event: retrieval_failed');
    expect(events.text).toContain('"status":"incomplete"');
  });

  it('distinguishes expired records from unknown run IDs', async () => {
    let now = Date.parse('2026-12-19T10:00:00.000Z');
    const manager = createFixtureSearchManager(undefined, {
      store: new InMemoryRunStore({ retentionMs: 100, now: () => now }),
      now: () => new Date(now),
    });
    const client = request.agent(createApp({ manager }));
    const start = await sameOrigin(client.post('/api/runs'))
      .send(searchInput)
      .expect(202);
    const jobId = start.body.job.jobId as string;
    await client.get(`/api/runs/${jobId}`).expect(200);
    now += 101;
    await client
      .get(`/api/runs/${jobId}`)
      .expect(410)
      .expect(({ body }) => expect(body.code).toBe('expired'));
  });
});
