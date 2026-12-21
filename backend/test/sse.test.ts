import { describe, expect, it } from 'vitest';
import request from 'supertest';
import type { ArticleIdentity, LinkOption } from '@wikipath/shared';
import {
  FixtureProvider,
  type FixtureArticle,
} from '../src/providers/fixture-provider.js';
import { createApp } from '../src/app.js';
import { LocalSessionManager } from '../src/services/local-session-manager.js';
import { createFixtureSearchManager } from './search-manager-fixture.js';

const sourceUrl = 'https://en.wikipedia.org/wiki/Page_0';

function identity(pageId: string, title: string): ArticleIdentity {
  return {
    pageId,
    title,
    canonicalUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`,
    namespace: 0,
    requestedReference: title,
    redirectChain: [],
  };
}

function chainFixture(articleCount: number): FixtureArticle[] {
  return Array.from({ length: articleCount }, (_unused, index) => {
    const pageId = `p${index}`;
    const title = `Page ${index}`;
    const options: LinkOption[] =
      index + 1 < articleCount
        ? [
            {
              optionId: `${pageId}:0`,
              sourceId: pageId,
              orderIndex: 0,
              originalHref: `/wiki/Page_${index + 1}`,
              safeClickUrl: `https://en.wikipedia.org/wiki/Page_${index + 1}`,
              observedLabel: `Next ${index + 1}`,
              context: null,
              targetReference: `Page ${index + 1}`,
              targetPageId: `p${index + 1}`,
              redirectChain: [],
              status: 'pending',
            },
          ]
        : [];
    return { identity: identity(pageId, title), options };
  });
}

function ownerFromCookie(header: string): string {
  const cookie = header.split(';')[0]?.split('=')[1] ?? '';
  return cookie.split('.')[0] ?? '';
}

function eventIds(body: string): number[] {
  return [...body.matchAll(/^id: (\d+)$/gm)].map((match) => Number(match[1]));
}

describe('SSE progress stream', () => {
  it('replays ordered events after Last-Event-ID and closes at terminal state', async () => {
    const manager = createFixtureSearchManager();
    const app = createApp({ manager, sessions: new LocalSessionManager() });
    const client = request.agent(app);
    const session = await client.get('/api/session').expect(200);
    const ownerId = ownerFromCookie(session.headers['set-cookie']?.[0] ?? '');
    const handle = manager.start(
      {
        sourceUrl: 'https://en.wikipedia.org/wiki/Source',
        targetUrl: 'https://en.wikipedia.org/wiki/Destination',
        maxArticles: 5,
      },
      ownerId,
    );
    await handle.completion;

    const first = await client
      .get(`/api/runs/${handle.job.jobId}/events`)
      .expect(200);
    expect(first.headers['content-type']).toContain('text/event-stream');
    expect(first.text).toContain('event: snapshot');
    expect(first.text).toContain('event: run_finished');
    const ids = eventIds(first.text);
    expect(ids.length).toBeGreaterThan(5);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));

    const lastSeen = ids[2];
    const resumed = await client
      .get(`/api/runs/${handle.job.jobId}/events`)
      .set('Last-Event-ID', String(lastSeen))
      .expect(200);
    expect(eventIds(resumed.text)).toEqual(ids.filter((id) => id > lastSeen!));
    expect(resumed.text).toContain('event: run_finished');
    const resumedByQuery = await client
      .get(`/api/runs/${handle.job.jobId}/events?after=${lastSeen}`)
      .expect(200);
    expect(eventIds(resumedByQuery.text)).toEqual(
      ids.filter((id) => id > lastSeen!),
    );
  });

  it('uses a bounded sync hint when replay is larger than the stream window', async () => {
    const fixture = chainFixture(170);
    const manager = createFixtureSearchManager(
      () => new FixtureProvider(fixture),
    );
    const app = createApp({ manager, sessions: new LocalSessionManager() });
    const client = request.agent(app);
    const session = await client.get('/api/session').expect(200);
    const ownerId = ownerFromCookie(session.headers['set-cookie']?.[0] ?? '');
    const handle = manager.start(
      {
        sourceUrl,
        targetUrl: 'https://en.wikipedia.org/wiki/Page_169',
        maxArticles: 170,
      },
      ownerId,
    );
    const result = await handle.completion;
    expect(result.status).toBe('found');
    expect(result.events.length).toBeGreaterThan(500);

    const stream = await client
      .get(`/api/runs/${handle.job.jobId}/events`)
      .expect(200);
    expect(stream.text).toContain('event: snapshot');
    expect(stream.text).toContain('event: sync_required');
    expect(stream.text).toContain('replay_window_exceeded');
    expect(eventIds(stream.text)).toHaveLength(0);
    const history = await client
      .get(`/api/runs/${handle.job.jobId}/history?limit=200`)
      .expect(200);
    expect(history.body.totalCount).toBe(result.events.length);
    expect(history.body.nextCursor).toBeTruthy();
  });

  it('uses a bounded sync hint for an event larger than the stream limit', async () => {
    const fixture = chainFixture(2);
    fixture[0]!.options[0]!.optionId = 'x'.repeat(70_000);
    const manager = createFixtureSearchManager(
      () => new FixtureProvider(fixture),
    );
    const app = createApp({ manager, sessions: new LocalSessionManager() });
    const client = request.agent(app);
    const session = await client.get('/api/session').expect(200);
    const ownerId = ownerFromCookie(session.headers['set-cookie']?.[0] ?? '');
    const handle = manager.start(
      {
        sourceUrl,
        targetUrl: 'https://en.wikipedia.org/wiki/Page_1',
        maxArticles: 2,
      },
      ownerId,
    );

    const result = await handle.completion;
    const stream = await client
      .get(`/api/runs/${handle.job.jobId}/events`)
      .expect(200);
    expect(result.status).toBe('found');
    expect(manager.get(handle.job.jobId, ownerId).job.state).toBe('found');
    expect(stream.text).toContain('event: sync_required');
    expect(stream.text).toContain('event_exceeds_stream_limit');
    expect(result.events.length).toBeGreaterThan(0);
  });

  it('rejects malformed replay IDs and never streams another owner’s events', async () => {
    const app = createApp({ manager: createFixtureSearchManager() });
    const owner = request.agent(app);
    const stranger = request.agent(app);
    await owner.get('/api/session').expect(200);
    const start = await owner
      .post('/api/runs')
      .set('Host', '127.0.0.1')
      .set('Origin', 'http://127.0.0.1')
      .send({
        sourceUrl: 'https://en.wikipedia.org/wiki/Source',
        targetUrl: 'https://en.wikipedia.org/wiki/Destination',
        maxArticles: 5,
      })
      .expect(202);
    await stranger.get('/api/session').expect(200);
    const jobId = start.body.job.jobId as string;
    await stranger
      .get(`/api/runs/${jobId}/events`)
      .expect(403)
      .expect(({ body }) => expect(body.code).toBe('invalid_request'));
    await owner
      .get(`/api/runs/${jobId}/events`)
      .set('Last-Event-ID', 'not-a-number')
      .expect(400);
  });
});
