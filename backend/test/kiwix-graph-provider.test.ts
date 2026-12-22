import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchInputSchema } from '@wikipath/shared';
import { runDepthFirstSearch } from '../src/algorithms/dfs.js';
import { KiwixGraphProvider } from '../src/providers/kiwix-graph-provider.js';
import { KiwixPrototypeProvider } from '../src/providers/kiwix-prototype-provider.js';
import { MediaWikiProvider } from '../src/providers/mediawiki-provider.js';
import { SqliteArticleCache } from '../src/services/sqlite-article-cache.js';
import { WikipediaRequestScheduler } from '../src/services/wikipedia-request-scheduler.js';

const bookName = 'wikipedia_en_computer_nopic_2026-12';
const baseUrl = 'http://127.0.0.1:8179';
const snapshotVersion = `sha256:${'a'.repeat(64)}`;
const reference = (title: string) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
const pageHtml = (title: string, body = '') =>
  `<html><body><h1 id="firstHeading">${title}</h1><div class="mw-parser-output">${body}</div></body></html>`;
const pages: Record<string, string> = {
  Source: pageHtml(
    'Source',
    `<a href="/content/${bookName}/Dead_end">First branch</a>
     <a href="/content/${bookName}/Branch">Second branch</a>`,
  ),
  Dead_end: pageHtml('Dead end'),
  Branch: pageHtml(
    'Branch',
    `<a href="/content/${bookName}/Destination">Exact destination link</a>`,
  ),
  Destination: pageHtml('Destination'),
};

const temporaryDirectories: string[] = [];
afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function localFetcher(articles: Record<string, string> = pages) {
  return vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input)).pathname;
    const title = decodeURIComponent(path.split('/').at(-1) ?? '');
    const html = articles[title];
    return html
      ? new Response(html, { headers: { 'content-type': 'text/html' } })
      : new Response(null, { status: 404 });
  });
}

function makeLive(fetcher: typeof fetch, enabled = false) {
  const scheduler = new WikipediaRequestScheduler({
    liveEnabled: enabled,
    userAgent: enabled ? 'WikiPathBot/0.1 (mailto:test@example.org)' : '',
    limits: {
      maxRequests: 20,
      requestTimeoutMs: 1_000,
      minRequestIntervalMs: 0,
      maxRunDurationMs: 10_000,
      maxResponseBytes: 100_000,
    },
    fetcher,
    wait: vi.fn(async () => {}),
  });
  return new MediaWikiProvider({ scheduler });
}

function makeProvider(
  localFetcherValue: typeof fetch,
  liveFetcher: typeof fetch = vi.fn<typeof fetch>(),
  options: { liveEnabled?: boolean; cache?: SqliteArticleCache } = {},
) {
  return new KiwixGraphProvider({
    local: new KiwixPrototypeProvider({
      baseUrl,
      bookName,
      fetcher: localFetcherValue,
    }),
    baseUrl,
    bookName,
    snapshotVersion,
    live: makeLive(liveFetcher, options.liveEnabled ?? false),
    liveEnabled: options.liveEnabled ?? false,
    persistentCache: options.cache ?? null,
  });
}

describe('source-aware Kiwix graph provider', () => {
  it('runs a deterministic local DFS with ordered evidence, backtracking, and no Wikipedia requests', async () => {
    const local = localFetcher();
    const external = vi.fn<typeof fetch>();
    const result = await runDepthFirstSearch(
      makeProvider(local, external),
      SearchInputSchema.parse({
        sourceUrl: reference('Source'),
        targetUrl: reference('Destination'),
        maxArticles: 4,
      }),
    );

    expect(result.status).toBe('found');
    expect(result.visitSequence).toHaveLength(4);
    expect(result.metrics.normalBacktracks).toBe(1);
    expect(result.metrics.networkRequests).toBe(0);
    expect(external).not.toHaveBeenCalled();
    expect(local).toHaveBeenCalled();
    expect(result.profile.kiwixRequests).toBe(local.mock.calls.length);
    expect(
      result.optionsByNode[result.source!.pageId]?.map(
        (item) => item.observedLabel,
      ),
    ).toEqual(['First branch', 'Second branch']);
    expect(result.path?.steps.map((step) => step.observedLabel)).toEqual([
      'Second branch',
      'Exact destination link',
    ]);
    expect(result.path?.steps.map((step) => step.observationSource)).toEqual([
      'kiwix',
      'kiwix',
    ]);
    expect(result.path?.steps[0]?.snapshotVersion).toBe(snapshotVersion);
    expect(result.profile.kiwixRequests).toBeGreaterThan(0);
  });

  it('falls back to the protected Live provider when a page is missing locally', async () => {
    const liveRequests: string[] = [];
    const liveFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      liveRequests.push(url.searchParams.get('action') ?? '');
      if (url.searchParams.get('action') === 'query') {
        return Response.json({
          query: { pages: [{ pageid: 909, ns: 0, title: 'Remote only' }] },
        });
      }
      return Response.json({
        parse: {
          pageid: 909,
          title: 'Remote only',
          revid: 99,
          text: '<div class="mw-parser-output"><a href="/wiki/Source">Source link</a></div>',
        },
      });
    });
    const local = localFetcher();
    const provider = makeProvider(local, liveFetcher, { liveEnabled: true });
    const identity = await provider.resolveArticle(reference('Remote only'));
    const observation = await provider.getOutgoingOptions(identity.value);

    expect(identity.value.dataSource).toBe('live-wikipedia');
    expect(observation.value.dataSource).toBe('live-wikipedia');
    expect(observation.value.options[0]).toMatchObject({
      sourceId: identity.value.pageId,
      observedLabel: 'Source link',
      originalHref: '/wiki/Source',
    });
    expect(liveRequests).toEqual(['query', 'parse']);
    expect(identity.networkRequests + observation.networkRequests).toBe(2);
  });

  it('falls back to Live when the configured Kiwix service is unavailable', async () => {
    const liveFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.searchParams.get('action') === 'query') {
        return Response.json({
          query: { pages: [{ pageid: 910, ns: 0, title: 'Remote only' }] },
        });
      }
      return Response.json({
        parse: {
          pageid: 910,
          title: 'Remote only',
          revid: 100,
          text: '<div class="mw-parser-output"><p>Live response</p></div>',
        },
      });
    });
    const unavailableLocal = vi.fn<typeof fetch>(() =>
      Promise.reject(new Error('Kiwix is offline')),
    );
    const provider = makeProvider(unavailableLocal, liveFetcher, {
      liveEnabled: true,
    });

    const identity = await provider.resolveArticle(reference('Remote only'));
    const observation = await provider.getOutgoingOptions(identity.value);
    expect(identity.value.dataSource).toBe('live-wikipedia');
    expect(observation.value.dataSource).toBe('live-wikipedia');
    expect(unavailableLocal).toHaveBeenCalledTimes(1);
    expect(liveFetcher).toHaveBeenCalledTimes(2);
  });

  it('falls back to Live when a local article response cannot be extracted', async () => {
    const local = vi.fn<typeof fetch>(
      async () =>
        new Response('<h1 id="firstHeading">Corrupt article</h1>', {
          headers: { 'content-type': 'text/html' },
        }),
    );
    const liveFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.searchParams.get('action') === 'query') {
        return Response.json({
          query: { pages: [{ pageid: 911, ns: 0, title: 'Corrupt article' }] },
        });
      }
      return Response.json({
        parse: {
          pageid: 911,
          title: 'Corrupt article',
          revid: 101,
          text: '<div class="mw-parser-output"><a href="/wiki/Computer">Computer</a></div>',
        },
      });
    });
    const provider = makeProvider(local, liveFetcher, { liveEnabled: true });
    const identity = await provider.resolveArticle(
      reference('Corrupt article'),
    );
    const observation = await provider.getOutgoingOptions(identity.value);

    expect(identity.value.dataSource).toBe('kiwix');
    expect(observation.value.dataSource).toBe('live-wikipedia');
    expect(observation.value.options[0]?.observedLabel).toBe('Computer');
    expect(liveFetcher).toHaveBeenCalledTimes(2);
  });

  it('reuses source-versioned SQLite observations after provider restart', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'wikipath-kiwix-cache-'));
    temporaryDirectories.push(directory);
    const cacheOptions = {
      databasePath: join(directory, 'articles.sqlite'),
      source: `kiwix:${bookName}`,
      sourceVersion: snapshotVersion,
      maxBytes: 2 * 1024 * 1024,
      freeBytes: () => 50 * 1024 ** 3,
    };
    const firstCache = new SqliteArticleCache(cacheOptions);
    const first = makeProvider(localFetcher(), vi.fn<typeof fetch>(), {
      cache: firstCache,
    });
    const identity = await first.resolveArticle(reference('Source'));
    await first.getOutgoingOptions(identity.value);
    const memoryIdentity = await first.resolveArticle(reference('Source'));
    const memoryObservation = await first.getOutgoingOptions(identity.value);
    expect(memoryIdentity.cacheHits).toBeGreaterThan(0);
    expect(memoryObservation.cacheHits).toBeGreaterThan(0);
    firstCache.close();

    const secondCache = new SqliteArticleCache(cacheOptions);
    const unavailableLocal = vi.fn<typeof fetch>(() => {
      throw new Error('local network should not be reached for cached data');
    });
    const second = makeProvider(unavailableLocal, vi.fn<typeof fetch>(), {
      cache: secondCache,
    });
    const cachedIdentity = await second.resolveArticle(reference('Source'));
    const cachedObservation = await second.getOutgoingOptions(
      cachedIdentity.value,
    );

    expect(cachedIdentity.value.dataSource).toBe('kiwix');
    expect(cachedObservation.value.dataSource).toBe('kiwix');
    expect(
      cachedObservation.value.options.map((item) => item.observedLabel),
    ).toEqual(['First branch', 'Second branch']);
    expect(cachedIdentity.cacheHits).toBeGreaterThan(0);
    expect(cachedObservation.cacheHits).toBeGreaterThan(0);
    expect(unavailableLocal).not.toHaveBeenCalled();
    secondCache.close();
  });

  it('replays the exact same cached and uncached DFS path and backtracking history', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'wikipath-dfs-replay-'));
    temporaryDirectories.push(directory);
    const cacheOptions = {
      databasePath: join(directory, 'articles.sqlite'),
      source: `kiwix:${bookName}`,
      sourceVersion: snapshotVersion,
      maxBytes: 2 * 1024 * 1024,
      freeBytes: () => 50 * 1024 ** 3,
    };
    const searchInput = SearchInputSchema.parse({
      sourceUrl: reference('Source'),
      targetUrl: reference('Destination'),
      maxArticles: 4,
    });
    const uncached = await runDepthFirstSearch(
      makeProvider(localFetcher()),
      searchInput,
    );

    const initialCache = new SqliteArticleCache(cacheOptions);
    const coldCached = await runDepthFirstSearch(
      makeProvider(localFetcher(), vi.fn<typeof fetch>(), {
        cache: initialCache,
      }),
      searchInput,
    );
    initialCache.close();
    const replayCache = new SqliteArticleCache(cacheOptions);
    const replay = await runDepthFirstSearch(
      makeProvider(
        vi.fn<typeof fetch>(() => {
          throw new Error('SQLite replay must not call Kiwix');
        }),
        vi.fn<typeof fetch>(),
        { cache: replayCache },
      ),
      searchInput,
    );

    expect(coldCached.status).toBe('found');
    expect(replay.status).toBe(uncached.status);
    expect(replay.visitSequence).toEqual(uncached.visitSequence);
    expect(replay.metrics.normalBacktracks).toBe(
      uncached.metrics.normalBacktracks,
    );
    expect(replay.path?.steps).toEqual(uncached.path?.steps);
    expect(replay.optionsByNode).toEqual(uncached.optionsByNode);
    expect(replayCache.getStats().observationHits).toBeGreaterThan(0);
    replayCache.close();
  });

  it('keeps Live and Kiwix cache namespaces separate for the same article title', () => {
    const directory = mkdtempSync(join(tmpdir(), 'wikipath-source-separated-'));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, 'articles.sqlite');
    const cacheDefaults = {
      databasePath,
      maxBytes: 2 * 1024 * 1024,
      freeBytes: () => 50 * 1024 ** 3,
    };
    const liveCache = new SqliteArticleCache({
      ...cacheDefaults,
      source: 'live-wikipedia',
      sourceVersion: 'mediawiki-action-parse-v1',
    });
    const kiwixCache = new SqliteArticleCache({
      ...cacheDefaults,
      source: `kiwix:${bookName}`,
      sourceVersion: snapshotVersion,
    });
    const liveIdentity = {
      pageId: '901',
      title: 'Source',
      canonicalUrl: reference('Source'),
      namespace: 0 as const,
      requestedReference: reference('Source'),
      redirectChain: [],
    };
    const localIdentity = {
      ...liveIdentity,
      pageId: `kiwix:${snapshotVersion.slice(7, 23)}:Source`,
      dataSource: 'kiwix' as const,
      snapshotVersion,
    };
    const observation = (pageId: string, label: string) => ({
      providerKind: 'live' as const,
      options: [
        {
          optionId: `${pageId}:0`,
          sourceId: pageId,
          orderIndex: 0,
          originalHref: '/wiki/Branch',
          safeClickUrl: reference('Branch'),
          observedLabel: label,
          context: null,
          targetReference: reference('Branch'),
          targetPageId: null,
          redirectChain: [],
          status: 'pending' as const,
        },
      ],
      extractionState: 'complete' as const,
      outgoingOptionCount: 1,
      revisionId: null,
      retrievedAt: new Date().toISOString(),
    });
    liveCache.putIdentity(liveIdentity);
    liveCache.putObservation(liveIdentity, observation('901', 'Live label'));
    kiwixCache.putIdentity(localIdentity);
    kiwixCache.putObservation(
      localIdentity,
      observation(localIdentity.pageId, 'Kiwix label'),
    );

    expect(liveCache.getIdentity(reference('Source'))?.pageId).toBe('901');
    expect(kiwixCache.getIdentity(reference('Source'))?.pageId).toBe(
      localIdentity.pageId,
    );
    expect(liveCache.getObservation('901')?.options[0]?.observedLabel).toBe(
      'Live label',
    );
    expect(
      kiwixCache.getObservation(localIdentity.pageId)?.options[0]
        ?.observedLabel,
    ).toBe('Kiwix label');
    liveCache.close();
    kiwixCache.close();
  });

  it('retains observed Kiwix redirects on the canonical local identity', async () => {
    const local = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: `/content/${bookName}/Destination` },
        }),
      )
      .mockResolvedValueOnce(
        new Response(pages['Destination'], {
          headers: { 'content-type': 'text/html' },
        }),
      );
    const result = await makeProvider(local).resolveArticle(
      reference('Destination alias'),
    );
    expect(result.value.title).toBe('Destination');
    expect(result.value.redirectChain).toEqual([
      'Destination alias',
      'Destination',
    ]);
    expect(result.value.snapshotVersion).toBe(snapshotVersion);
    expect(local.mock.calls[0]?.[1]?.method).toBe('HEAD');
  });

  it('does not fall back to Live after cancellation of a local retrieval', async () => {
    const local = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new Error('aborted')),
            {
              once: true,
            },
          );
        }),
    );
    const live = vi.fn<typeof fetch>();
    const provider = makeProvider(local, live, { liveEnabled: true });
    const controller = new AbortController();
    const pending = provider.resolveArticle(
      reference('Remote only'),
      controller.signal,
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' });
    expect(live).not.toHaveBeenCalled();
  });
});
