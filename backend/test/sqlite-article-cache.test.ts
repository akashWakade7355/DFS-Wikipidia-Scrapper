import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ArticleIdentitySchema,
  SearchInputSchema,
  type ArticleIdentity,
} from '@wikipath/shared';
import { runDepthFirstSearch } from '../src/algorithms/dfs.js';
import { MediaWikiProvider } from '../src/providers/mediawiki-provider.js';
import { extractArticleLinks } from '../src/services/article-link-extractor.js';
import { WIKIPEDIA_API_ENDPOINT } from '../src/services/article-resolver.js';
import {
  MINIMUM_FREE_DISK_BYTES,
  SqliteArticleCache,
} from '../src/services/sqlite-article-cache.js';
import { WikipediaRequestScheduler } from '../src/services/wikipedia-request-scheduler.js';

const directories: string[] = [];
const CACHE_NOW = Date.parse('2026-12-20T12:00:00.000Z');
const articleUrl = (title: string) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;

function temporaryDatabase(): string {
  const directory = mkdtempSync(join(tmpdir(), 'wikipath-sqlite-cache-'));
  directories.push(directory);
  return join(directory, 'graph.sqlite');
}

function identity(
  title = 'Canonical Article',
  requestedTitle = title,
  pageId = '123',
  redirectChain: string[] = [],
): ArticleIdentity {
  return ArticleIdentitySchema.parse({
    pageId,
    title,
    canonicalUrl: articleUrl(title),
    namespace: 0,
    requestedReference: articleUrl(requestedTitle),
    redirectChain,
  });
}

function completeObservation(
  pageId = '123',
  retrievedAt = new Date(CACHE_NOW).toISOString(),
) {
  return extractArticleLinks({
    html: `<div class="mw-parser-output"><h2>Intro</h2><a href="/wiki/First">  First label </a><a href="/wiki/Second#Part">Second label</a></div>`,
    sourcePageId: pageId,
    sourceTitle: 'Canonical Article',
    sourceUrl: articleUrl('Canonical Article'),
    revisionId: 987,
    retrievedAt,
  });
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('SQLite article cache', () => {
  it('persists canonical identities, redirects, revision evidence, exact labels, and link order', () => {
    const databasePath = temporaryDatabase();
    const cache = new SqliteArticleCache({
      databasePath,
      now: () => CACHE_NOW,
    });
    const article = identity('Canonical Article', 'Article Alias', '123', [
      'Article Alias',
      'Canonical Article',
    ]);
    cache.putIdentity(article);
    cache.putObservation(article, {
      providerKind: 'live',
      ...completeObservation(),
    });

    const hitIdentity = cache.getIdentity(articleUrl('Article Alias'));
    const hitObservation = cache.getObservation('123');
    expect(hitIdentity).toMatchObject({
      pageId: '123',
      title: 'Canonical Article',
      requestedReference: articleUrl('Article Alias'),
      redirectChain: ['Article Alias', 'Canonical Article'],
    });
    expect(hitObservation).toMatchObject({
      providerKind: 'cached',
      revisionId: '987',
      options: [
        {
          orderIndex: 0,
          observedLabel: 'First label',
          originalHref: '/wiki/First',
        },
        {
          orderIndex: 1,
          observedLabel: 'Second label',
          originalHref: '/wiki/Second#Part',
        },
      ],
    });
    expect(cache.getStats()).toMatchObject({
      articles: 1,
      observations: 1,
      links: 2,
      redirects: 2,
      identityHits: 1,
      observationHits: 1,
    });
    cache.close();

    const reopened = new SqliteArticleCache({
      databasePath,
      now: () => CACHE_NOW,
    });
    expect(reopened.getIdentity(articleUrl('Article Alias'))?.pageId).toBe(
      '123',
    );
    expect(
      reopened
        .getObservation('123')
        ?.options.map((option) => option.orderIndex),
    ).toEqual([0, 1]);
    reopened.close();
  });

  it('expires identities and complete observations using the configured TTL', () => {
    const databasePath = temporaryDatabase();
    let now = Date.parse('2026-12-20T00:00:00.000Z');
    const cache = new SqliteArticleCache({
      databasePath,
      ttlMs: 1_000,
      now: () => now,
    });
    const article = identity();
    cache.putIdentity(article);
    cache.putObservation(article, {
      providerKind: 'live',
      ...completeObservation('123', new Date(now).toISOString()),
    });
    now += 1_001;

    expect(cache.getObservation(article.pageId)).toBeUndefined();
    expect(cache.getIdentity(article.requestedReference)).toBeUndefined();
    expect(cache.getStats()).toMatchObject({
      articles: 0,
      observations: 0,
      links: 0,
      expiredRecords: 2,
    });
    cache.close();
  });

  it('invalidates old extraction data while retaining valid canonical identities', () => {
    const databasePath = temporaryDatabase();
    const article = identity();
    const first = new SqliteArticleCache({
      databasePath,
      extractionSchemaVersion: 1,
      now: () => CACHE_NOW,
    });
    first.putIdentity(article);
    first.putObservation(article, {
      providerKind: 'live',
      ...completeObservation(),
    });
    first.close();

    const updated = new SqliteArticleCache({
      databasePath,
      extractionSchemaVersion: 2,
      now: () => CACHE_NOW,
    });
    expect(updated.getIdentity(article.requestedReference)?.pageId).toBe('123');
    expect(updated.getObservation('123')).toBeUndefined();
    expect(updated.getStats()).toMatchObject({
      articles: 1,
      observations: 0,
      links: 0,
      invalidations: 1,
    });
    updated.close();
  });

  it('invalidates records created by an incompatible cache schema version', () => {
    const databasePath = temporaryDatabase();
    const first = new SqliteArticleCache({ databasePath, schemaVersion: 1 });
    first.putIdentity(identity());
    first.close();

    const updated = new SqliteArticleCache({ databasePath, schemaVersion: 2 });
    expect(
      updated.getIdentity(articleUrl('Canonical Article')),
    ).toBeUndefined();
    expect(updated.getStats()).toMatchObject({ articles: 0, invalidations: 1 });
    updated.close();
  });

  it('keeps data sources isolated in a shared database', () => {
    const databasePath = temporaryDatabase();
    const live = new SqliteArticleCache({
      databasePath,
      source: 'live-wikipedia',
    });
    const kiwix = new SqliteArticleCache({ databasePath, source: 'kiwix' });
    live.putIdentity(identity('Live Canonical', 'Live Canonical', '42'));
    kiwix.putIdentity(identity('Offline Canonical', 'Offline Canonical', '42'));

    expect(live.getIdentity(articleUrl('Live Canonical'))?.title).toBe(
      'Live Canonical',
    );
    expect(live.getIdentity(articleUrl('Offline Canonical'))).toBeUndefined();
    expect(kiwix.getIdentity(articleUrl('Offline Canonical'))?.title).toBe(
      'Offline Canonical',
    );
    live.close();
    kiwix.close();
  });

  it('expires negative identity entries and keeps them source-isolated', () => {
    const databasePath = temporaryDatabase();
    let now = CACHE_NOW;
    const defaults = {
      databasePath,
      now: () => now,
      negativeIdentityTtlMs: 1_000,
      freeBytes: () => 50 * 1024 ** 3,
    };
    const kiwix = new SqliteArticleCache({ ...defaults, source: 'kiwix' });
    const live = new SqliteArticleCache({
      ...defaults,
      source: 'live-wikipedia',
    });

    kiwix.putMissingIdentity(articleUrl('Not in this snapshot'));
    expect(kiwix.getMissingIdentity(articleUrl('Not in this snapshot'))).toBe(
      true,
    );
    expect(live.getMissingIdentity(articleUrl('Not in this snapshot'))).toBe(
      false,
    );
    now += 1_001;
    expect(kiwix.getMissingIdentity(articleUrl('Not in this snapshot'))).toBe(
      false,
    );
    expect(kiwix.getStats()).toMatchObject({
      negativeIdentityHits: 1,
      negativeIdentityWrites: 1,
      expiredNegativeIdentities: 1,
    });
    kiwix.close();
    live.close();
  });

  it('clears a negative identity when a positive identity is stored', () => {
    const cache = new SqliteArticleCache({ databasePath: temporaryDatabase() });
    cache.putMissingIdentity(articleUrl('Canonical Article'));
    cache.putIdentity(identity());

    expect(cache.getMissingIdentity(articleUrl('Canonical Article'))).toBe(
      false,
    );
    expect(cache.getIdentity(articleUrl('Canonical Article'))?.pageId).toBe(
      '123',
    );
    cache.close();
  });

  it('invalidates negative identities when the Kiwix snapshot changes', () => {
    const databasePath = temporaryDatabase();
    const firstSnapshot = new SqliteArticleCache({
      databasePath,
      source: 'kiwix:test-book',
      sourceVersion: 'snapshot-one',
    });
    firstSnapshot.putMissingIdentity(articleUrl('Snapshot-only miss'));
    firstSnapshot.close();

    const updatedSnapshot = new SqliteArticleCache({
      databasePath,
      source: 'kiwix:test-book',
      sourceVersion: 'snapshot-two',
    });
    expect(
      updatedSnapshot.getMissingIdentity(articleUrl('Snapshot-only miss')),
    ).toBe(false);
    expect(updatedSnapshot.getStats().invalidations).toBe(1);
    updatedSnapshot.close();
  });

  it('does not cache partial observations and skips writes at the storage boundary', () => {
    const databasePath = temporaryDatabase();
    let freeBytes = MINIMUM_FREE_DISK_BYTES + 128 * 1024;
    const cache = new SqliteArticleCache({
      databasePath,
      maxBytes: 1024 * 1024,
      freeBytes: () => freeBytes,
    });
    const article = identity();
    cache.putIdentity(article);
    cache.putObservation(article, {
      providerKind: 'live',
      options: [],
      extractionState: 'partial',
      outgoingOptionCount: null,
      revisionId: null,
      retrievedAt: null,
    });
    expect(cache.getObservation('123')).toBeUndefined();
    freeBytes = MINIMUM_FREE_DISK_BYTES;
    cache.putIdentity(identity('Another Article', 'Another Article', '124'));
    expect(cache.getStats()).toMatchObject({
      articles: 1,
      observations: 0,
      skippedWrites: 1,
    });
    cache.close();
  });

  it('stops article writes before exceeding the configured database budget', () => {
    const databasePath = temporaryDatabase();
    const cache = new SqliteArticleCache({
      databasePath,
      maxBytes: 1024 * 1024,
    });
    cache.putIdentity(identity('Small Article', 'Small Article', 'small'));
    const oversized = identity('Large Article', 'Large Article', 'large', [
      ...Array.from(
        { length: 12 },
        (_, index) => `${index}-${'x'.repeat(100_000)}`,
      ),
    ]);
    cache.putIdentity(oversized);

    expect(cache.getStats()).toMatchObject({
      articles: 1,
      skippedWrites: 1,
    });
    cache.close();
  });

  it('rejects unsafe cache sizes during initialization', () => {
    expect(
      () =>
        new SqliteArticleCache({
          databasePath: temporaryDatabase(),
          maxBytes: 1,
        }),
    ).toThrow(/at least 1 MiB/);
  });
});

describe('MediaWikiProvider SQLite integration', () => {
  it('uses SQLite after restart and then the memory cache without network requests', async () => {
    const databasePath = temporaryDatabase();
    const firstCache = new SqliteArticleCache({ databasePath });
    const firstFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.searchParams.get('action') === 'query') {
        return Response.json({
          query: { pages: [{ pageid: 123, ns: 0, title: 'Source' }] },
        });
      }
      return Response.json({
        parse: {
          pageid: 123,
          title: 'Source',
          revid: 456,
          text: `<div class="mw-parser-output"><a href="/wiki/Target">Target label</a></div>`,
        },
      });
    });
    const firstScheduler = new WikipediaRequestScheduler({
      liveEnabled: true,
      userAgent: 'WikiPath cache test (mailto:test@example.org)',
      limits: {
        maxRequests: 10,
        requestTimeoutMs: 1_000,
        minRequestIntervalMs: 0,
        maxRunDurationMs: 10_000,
        maxResponseBytes: 100_000,
      },
      fetcher: firstFetcher,
      wait: vi.fn(async () => {}),
    });
    const firstProvider = new MediaWikiProvider({
      scheduler: firstScheduler,
      persistentCache: firstCache,
    });
    const firstIdentity = await firstProvider.resolveArticle(
      articleUrl('Source'),
    );
    const firstObservation = await firstProvider.getOutgoingOptions(
      firstIdentity.value,
    );
    expect(firstFetcher).toHaveBeenCalledTimes(2);
    expect(firstObservation.value.options[0]).toMatchObject({
      observedLabel: 'Target label',
      originalHref: '/wiki/Target',
    });
    firstCache.close();

    const secondCache = new SqliteArticleCache({ databasePath });
    const secondFetcher = vi.fn<typeof fetch>(async () => {
      throw new Error('A valid cache hit must not call Wikipedia');
    });
    const secondScheduler = new WikipediaRequestScheduler({
      liveEnabled: true,
      userAgent: 'WikiPath cache test (mailto:test@example.org)',
      limits: {
        maxRequests: 10,
        requestTimeoutMs: 1_000,
        minRequestIntervalMs: 0,
        maxRunDurationMs: 10_000,
        maxResponseBytes: 100_000,
      },
      fetcher: secondFetcher,
      wait: vi.fn(async () => {}),
    });
    const secondProvider = new MediaWikiProvider({
      scheduler: secondScheduler,
      persistentCache: secondCache,
    });
    const sqliteIdentity = await secondProvider.resolveArticle(
      articleUrl('Source'),
    );
    const sqliteObservation = await secondProvider.getOutgoingOptions(
      sqliteIdentity.value,
    );
    expect(sqliteObservation.value.providerKind).toBe('cached');
    expect(sqliteObservation.value.retrievedAt).toBe(
      firstObservation.value.retrievedAt,
    );
    expect(secondFetcher).not.toHaveBeenCalled();
    expect(
      sqliteIdentity.networkRequests + sqliteObservation.networkRequests,
    ).toBe(0);
    expect(sqliteIdentity.cacheHits + sqliteObservation.cacheHits).toBe(2);

    const memoryIdentity = await secondProvider.resolveArticle(
      articleUrl('Source'),
    );
    const memoryObservation = await secondProvider.getOutgoingOptions(
      sqliteIdentity.value,
    );
    expect(
      memoryIdentity.networkRequests + memoryObservation.networkRequests,
    ).toBe(0);
    expect(secondCache.getStats()).toMatchObject({
      identityHits: 1,
      observationHits: 1,
      articles: 1,
      links: 1,
    });
    expect(
      secondFetcher.mock.calls.every((call) =>
        String(call[0]).startsWith(WIKIPEDIA_API_ENDPOINT),
      ),
    ).toBe(true);
    secondCache.close();
  });

  it('continues live retrieval when persistent cache reads and writes fail', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.searchParams.get('action') === 'query') {
        return Response.json({
          query: { pages: [{ pageid: 77, ns: 0, title: 'Source' }] },
        });
      }
      return Response.json({
        parse: {
          pageid: 77,
          title: 'Source',
          text: `<div class="mw-parser-output"><a href="/wiki/Target">Target</a></div>`,
        },
      });
    });
    const scheduler = new WikipediaRequestScheduler({
      liveEnabled: true,
      userAgent: 'WikiPath cache test (mailto:test@example.org)',
      limits: {
        maxRequests: 10,
        requestTimeoutMs: 1_000,
        minRequestIntervalMs: 0,
        maxRunDurationMs: 10_000,
        maxResponseBytes: 100_000,
      },
      fetcher,
      wait: vi.fn(async () => {}),
    });
    const closedCache = new SqliteArticleCache({
      databasePath: temporaryDatabase(),
    });
    closedCache.close();
    const provider = new MediaWikiProvider({
      scheduler,
      persistentCache: closedCache,
    });

    const resolved = await provider.resolveArticle(articleUrl('Source'));
    const observation = await provider.getOutgoingOptions(resolved.value);
    expect(observation.value.extractionState).toBe('complete');
    expect(resolved.networkRequests + observation.networkRequests).toBe(2);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('replays the exact Found path from SQLite through the unchanged DFS', async () => {
    const databasePath = temporaryDatabase();
    const firstCache = new SqliteArticleCache({ databasePath });
    const firstFetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      if (url.searchParams.get('action') === 'query') {
        return Response.json({
          query: {
            pages: [
              { pageid: 1, ns: 0, title: 'Source' },
              { pageid: 2, ns: 0, title: 'Target' },
            ],
          },
        });
      }
      return Response.json({
        parse: {
          pageid: 1,
          title: 'Source',
          revid: 12,
          text: `<div class="mw-parser-output"><a href="/wiki/Target">Exact observed label</a></div>`,
        },
      });
    });
    const makeScheduler = (fetcher: typeof fetch) =>
      new WikipediaRequestScheduler({
        liveEnabled: true,
        userAgent: 'WikiPath cache test (mailto:test@example.org)',
        limits: {
          maxRequests: 10,
          requestTimeoutMs: 1_000,
          minRequestIntervalMs: 0,
          maxRunDurationMs: 10_000,
          maxResponseBytes: 100_000,
        },
        fetcher,
        wait: vi.fn(async () => {}),
      });
    const input = SearchInputSchema.parse({
      sourceUrl: articleUrl('Source'),
      targetUrl: articleUrl('Target'),
      maxArticles: 3,
    });
    const first = await runDepthFirstSearch(
      new MediaWikiProvider({
        runId: 'sqlite-dfs-first',
        scheduler: makeScheduler(firstFetcher),
        persistentCache: firstCache,
      }),
      input,
    );
    expect(first.status).toBe('found');
    expect(first.metrics.networkRequests).toBe(2);
    expect(first.path?.steps[0]).toMatchObject({
      observedLabel: 'Exact observed label',
      originalHref: '/wiki/Target',
    });
    firstCache.close();

    const restartedCache = new SqliteArticleCache({ databasePath });
    const noNetwork = vi.fn<typeof fetch>(async () => {
      throw new Error('The persisted DFS path should not call Wikipedia');
    });
    const restarted = await runDepthFirstSearch(
      new MediaWikiProvider({
        runId: 'sqlite-dfs-restart',
        scheduler: makeScheduler(noNetwork),
        persistentCache: restartedCache,
      }),
      input,
    );
    expect(restarted.status).toBe('found');
    expect(restarted.metrics.networkRequests).toBe(0);
    expect(restarted.path?.steps[0]).toMatchObject({
      observedLabel: 'Exact observed label',
      originalHref: '/wiki/Target',
    });
    expect(noNetwork).not.toHaveBeenCalled();
    restartedCache.close();
  });
});
