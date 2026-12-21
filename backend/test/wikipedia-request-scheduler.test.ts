import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OperationalLimits } from '@wikipath/shared';
import { WikipediaRequestScheduler } from '../src/services/wikipedia-request-scheduler.js';
import { WIKIPEDIA_API_ENDPOINT } from '../src/services/article-resolver.js';

const limits: OperationalLimits = {
  maxRequests: 10,
  requestTimeoutMs: 1_000,
  minRequestIntervalMs: 0,
  maxRunDurationMs: 10_000,
  maxResponseBytes: 1_024,
};
const userAgent = 'WikiPathBot/0.1 (mailto:wikipath@example.org)';

function scheduler(overrides: Record<string, unknown> = {}) {
  return new WikipediaRequestScheduler({
    liveEnabled: true,
    userAgent,
    limits,
    wait: vi.fn(async () => {}),
    fetcher: vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ query: { pages: [{ pageid: 1 }] } })),
    ...overrides,
  });
}

describe('WikipediaRequestScheduler', () => {
  afterEach(() => vi.restoreAllMocks());

  it('allows only fixed-endpoint GET requests with the configured User-Agent', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({ ok: true }));
    const subject = scheduler({ fetcher });
    await subject.request('one', `${WIKIPEDIA_API_ENDPOINT}?action=query`);
    const call = fetcher.mock.calls[0];
    const outboundUrl = new URL(String(call?.[0]));
    expect(outboundUrl.origin + outboundUrl.pathname).toBe(
      WIKIPEDIA_API_ENDPOINT,
    );
    expect(outboundUrl.searchParams.get('maxlag')).toBe('5');
    expect(call?.[1]?.method).toBe('GET');
    expect(call?.[1]?.redirect).toBe('error');
    expect(call?.[1]?.headers).toMatchObject({ 'user-agent': userAgent });
    await expect(
      subject.request('one', 'https://example.org/'),
    ).rejects.toMatchObject({ code: 'invalid_reference' });
    await expect(
      subject.request('one', WIKIPEDIA_API_ENDPOINT, { method: 'POST' }),
    ).rejects.toMatchObject({ code: 'invalid_reference' });
  });

  it('serializes requests and reports cache hits without a second fetch', async () => {
    let active = 0;
    let maximumActive = 0;
    const fetcher = vi.fn<typeof fetch>(async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await Promise.resolve();
      active -= 1;
      return Response.json({ ok: true });
    });
    const subject = scheduler({ fetcher });
    const endpoint = `${WIKIPEDIA_API_ENDPOINT}?action=parse&page=A`;
    const [first, second] = await Promise.all([
      subject.request('first', endpoint),
      subject.request('second', endpoint),
    ]);
    expect(maximumActive).toBe(1);
    expect(first.networkRequests).toBe(1);
    expect(second.cacheHits).toBe(1);
    expect(second.retrievedAt).toBe(first.retrievedAt);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('expires cache entries and applies the minimum request interval', async () => {
    let now = 1_000;
    const wait = vi.fn(async (milliseconds: number) => {
      now += milliseconds;
    });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({ ok: true }));
    const subject = scheduler({
      fetcher,
      wait,
      now: () => now,
      cacheTtlMs: 50,
      limits: { ...limits, minRequestIntervalMs: 100 },
    });
    const url = `${WIKIPEDIA_API_ENDPOINT}?action=query&titles=Cache`;
    const first = await subject.request('cache', url);
    expect(first.schedulerWaitMs).toBeLessThan(10);
    expect(first.networkMs).toBeGreaterThanOrEqual(0);
    const hit = await subject.request('cache', url);
    expect(hit.cacheHits).toBe(1);
    expect(hit.schedulerWaitMs).toBeLessThan(10);
    now += 51;
    const miss = await subject.request('cache', url);
    expect(miss.networkRequests).toBe(1);
    expect(miss.schedulerWaitMs).toBeCloseTo(49, 0);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledWith(49, undefined);
  });

  it('honors request caps and retries throttled responses with Retry-After', async () => {
    const wait = vi.fn(async () => {});
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('throttled', {
          status: 429,
          headers: { 'retry-after': '2' },
        }),
      )
      .mockResolvedValueOnce(Response.json({ ok: true }));
    const subject = scheduler({
      fetcher,
      wait,
      limits: { ...limits, maxRequests: 2 },
    });
    const result = await subject.request(
      'limited',
      `${WIKIPEDIA_API_ENDPOINT}?action=query&titles=A`,
    );
    expect(result.networkRequests).toBe(2);
    expect(wait).toHaveBeenCalledWith(5_000, undefined);
    await expect(
      subject.request(
        'limited',
        `${WIKIPEDIA_API_ENDPOINT}?action=query&titles=B`,
      ),
    ).rejects.toMatchObject({ code: 'resource_limit', networkRequests: 0 });
  });

  it('retries a MediaWiki maxlag payload and never exceeds the response cap', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: { code: 'maxlag' } }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    const subject = scheduler({ fetcher, wait: vi.fn(async () => {}) });
    const result = await subject.request(
      'lag',
      `${WIKIPEDIA_API_ENDPOINT}?action=query`,
    );
    expect(result.networkRequests).toBe(2);

    const tooLarge = scheduler({
      fetcher: vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(new Uint8Array(1_025))),
    });
    await expect(
      tooLarge.request('large', `${WIKIPEDIA_API_ENDPOINT}?action=query`),
    ).rejects.toMatchObject({ code: 'resource_limit', networkRequests: 1 });
  });

  it('does not repeat a proxy 503 response that contains no Retry-After signal', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('upstream timeout', { status: 503 }));
    const subject = scheduler({ fetcher });
    const result = await subject.request(
      'proxy-error',
      `${WIKIPEDIA_API_ENDPOINT}?action=query`,
    );
    expect(result.response.status).toBe(503);
    expect(result.networkRequests).toBe(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('preserves a specific per-request timeout reason after bounded retries', async () => {
    const fetcher = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new Error('request aborted')),
          );
        }),
    );
    const subject = scheduler({
      fetcher,
      timeoutMs: 10,
      retries: 0,
    });

    await expect(
      subject.request('timeout', `${WIKIPEDIA_API_ENDPOINT}?action=query`),
    ).rejects.toMatchObject({
      code: 'temporary_failure',
      message: 'Wikipedia request timed out after 10 ms and 1 attempts',
      networkRequests: 1,
    });
  });

  it('requires explicit live enablement and a descriptive contact User-Agent', async () => {
    expect(
      () =>
        new WikipediaRequestScheduler({
          liveEnabled: true,
          userAgent: '',
          limits,
        }),
    ).toThrow(/operator email/);
    const disabled = new WikipediaRequestScheduler({
      liveEnabled: false,
      userAgent: '',
      limits,
    });
    await expect(
      disabled.request('disabled', `${WIKIPEDIA_API_ENDPOINT}?action=query`),
    ).rejects.toMatchObject({ code: 'resource_limit' });
  });

  it('cancels queued work before it can make a request', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ ok: true }));
    const subject = scheduler({ fetcher });
    const controller = new AbortController();
    const first = subject.request('first', `${WIKIPEDIA_API_ENDPOINT}?a=1`);
    const second = subject.request(
      'second',
      `${WIKIPEDIA_API_ENDPOINT}?a=2`,
      {},
      controller.signal,
    );
    controller.abort();
    await first;
    await expect(second).rejects.toMatchObject({ code: 'cancelled' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('cancels an in-flight fetch and records the actual request', async () => {
    const controller = new AbortController();
    const fetcher = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new Error('aborted')),
          );
        }),
    );
    const subject = scheduler({ fetcher });
    const request = subject.request(
      'active',
      `${WIKIPEDIA_API_ENDPOINT}?action=query`,
      {},
      controller.signal,
    );
    await Promise.resolve();
    await Promise.resolve();
    controller.abort();
    await expect(request).rejects.toMatchObject({
      code: 'cancelled',
      networkRequests: 1,
    });
  });
});
