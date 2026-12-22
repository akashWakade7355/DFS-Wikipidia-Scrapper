import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { SearchInputSchema } from '@wikipath/shared';
import { runDepthFirstSearch } from '../src/algorithms/dfs.js';
import { KiwixGraphProvider } from '../src/providers/kiwix-graph-provider.js';
import { KiwixPrototypeProvider } from '../src/providers/kiwix-prototype-provider.js';
import { MediaWikiProvider } from '../src/providers/mediawiki-provider.js';
import {
  ARTICLE_EXTRACTION_SCHEMA_VERSION,
  WIKIPEDIA_DATA_SOURCE_VERSION,
  SqliteArticleCache,
} from '../src/services/sqlite-article-cache.js';
import {
  resolveKiwixConfiguration,
  resolveMediaWikiConfiguration,
  VALIDATED_WIKIMEDIA_LIMITS,
} from '../src/services/wikipedia-config.js';
import type { GraphProvider } from '../src/providers/graph-provider.js';
import type { SearchProfile, TraversalEvent } from '@wikipath/shared';
import { WikipediaRequestScheduler } from '../src/services/wikipedia-request-scheduler.js';

const PAIRS = [
  { id: 'ada-computer', source: 'Ada Lovelace', target: 'Computer' },
  {
    id: 'computer-ai',
    source: 'Computer',
    target: 'Artificial intelligence',
  },
  { id: 'film-marvel', source: 'Film', target: 'Marvel Comics' },
  { id: 'mathematics-algorithm', source: 'Mathematics', target: 'Algorithm' },
] as const;

type Mode = 'kiwix-only' | 'hybrid';
type CacheStage = 'cold' | 'sqlite-warm' | 'memory-warm';

interface CacheCounterSnapshot {
  identityHits: number;
  observationHits: number;
  negativeIdentityHits: number;
  identityMisses: number;
  observationMisses: number;
  negativeIdentityMisses: number;
}

function titleUrl(title: string): string {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
}

function pause(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function parseList<T extends string>(
  value: string | undefined,
  allowed: T[],
): T[] {
  if (!value?.trim()) return [];
  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const invalid = entries.filter((entry) => !allowed.includes(entry as T));
  if (invalid.length > 0) {
    throw new Error(`Unsupported benchmark value: ${invalid.join(', ')}`);
  }
  return entries as T[];
}

function cacheCounterSnapshot(cache: SqliteArticleCache): CacheCounterSnapshot {
  const stats = cache.getStats();
  return {
    identityHits: stats.identityHits,
    observationHits: stats.observationHits,
    negativeIdentityHits: stats.negativeIdentityHits,
    identityMisses: stats.identityMisses,
    observationMisses: stats.observationMisses,
    negativeIdentityMisses: stats.negativeIdentityMisses,
  };
}

function makeCaches(databasePath: string, snapshotVersion: string) {
  const liveConfiguration = resolveMediaWikiConfiguration();
  const kiwix = new SqliteArticleCache({
    databasePath,
    maxBytes: liveConfiguration.articleCacheMaxBytes,
    ttlMs: liveConfiguration.articleCacheTtlMs,
    source: 'kiwix:wikipedia_en_computer_nopic_2026-12',
    sourceVersion: snapshotVersion,
  });
  const live = new SqliteArticleCache({
    databasePath,
    maxBytes: liveConfiguration.articleCacheMaxBytes,
    ttlMs: liveConfiguration.articleCacheTtlMs,
    source: 'live-wikipedia',
    sourceVersion: WIKIPEDIA_DATA_SOURCE_VERSION,
    extractionSchemaVersion: ARTICLE_EXTRACTION_SCHEMA_VERSION,
  });
  return { kiwix, live };
}

function makeProvider(
  mode: Mode,
  databasePath: string,
  configuration: ReturnType<typeof resolveKiwixConfiguration>,
  apiRequestCap: number,
): {
  provider: GraphProvider;
  kiwixCache: SqliteArticleCache;
  liveCache: SqliteArticleCache;
} {
  const caches = makeCaches(databasePath, configuration.snapshotVersion!);
  const liveSettings = resolveMediaWikiConfiguration(
    mode === 'hybrid' ? undefined : { WIKIPATH_WIKIMEDIA_LIVE: 'false' },
  );
  const scheduler = new WikipediaRequestScheduler({
    ...liveSettings,
    limits: {
      ...liveSettings.limits,
      maxRequests: Math.min(apiRequestCap, liveSettings.limits.maxRequests),
    },
  });
  return {
    provider: new KiwixGraphProvider({
      local: new KiwixPrototypeProvider({
        baseUrl: configuration.baseUrl,
        bookName: configuration.bookName,
      }),
      baseUrl: configuration.baseUrl,
      bookName: configuration.bookName,
      snapshotVersion: configuration.snapshotVersion!,
      live: new MediaWikiProvider({ scheduler, persistentCache: caches.live }),
      liveEnabled: mode === 'hybrid',
      persistentCache: caches.kiwix,
    }),
    kiwixCache: caches.kiwix,
    liveCache: caches.live,
  };
}

function closeCaches(caches: {
  kiwixCache: SqliteArticleCache;
  liveCache: SqliteArticleCache;
}): void {
  caches.kiwixCache.close();
  caches.liveCache.close();
}

async function runSearch(
  provider: GraphProvider,
  pair: (typeof PAIRS)[number],
  budget: number,
): Promise<{
  result: Awaited<ReturnType<typeof runDepthFirstSearch>>;
  elapsedMs: number;
  timeToFirstTraversalEventMs: number | null;
  peakRssBytes: number;
  startingRssBytes: number;
}> {
  const startedAt = performance.now();
  const startingRssBytes = process.memoryUsage().rss;
  let peakRssBytes = startingRssBytes;
  let timeToFirstTraversalEventMs: number | null = null;
  const sampler = setInterval(() => {
    peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
  }, 5);
  const onEvent = (event: TraversalEvent) => {
    if (event.kind === 'node_entered' && timeToFirstTraversalEventMs === null) {
      timeToFirstTraversalEventMs = performance.now() - startedAt;
    }
  };
  try {
    const result = await runDepthFirstSearch(
      provider,
      SearchInputSchema.parse({
        sourceUrl: titleUrl(pair.source),
        targetUrl: titleUrl(pair.target),
        maxArticles: budget,
      }),
      { maxDurationMs: 180_000, onEvent },
    );
    const elapsedMs = performance.now() - startedAt;
    peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
    return {
      result,
      elapsedMs,
      timeToFirstTraversalEventMs,
      peakRssBytes,
      startingRssBytes,
    };
  } finally {
    clearInterval(sampler);
  }
}

function pathEvidence(result: Awaited<ReturnType<typeof runDepthFirstSearch>>) {
  return (
    result.path?.steps.map((step) => ({
      from: step.from.title,
      label: step.observedLabel,
      originalHref: step.originalHref,
      next: step.next.title,
      observationSource: step.observationSource ?? null,
      snapshotVersion: step.snapshotVersion ?? null,
    })) ?? null
  );
}

function sourceCounts(result: Awaited<ReturnType<typeof runDepthFirstSearch>>) {
  const articleSources: Record<string, number> = {};
  const observationSources: Record<string, number> = {};
  for (const node of result.nodes) {
    const articleSource = node.article.dataSource ?? 'unknown';
    articleSources[articleSource] = (articleSources[articleSource] ?? 0) + 1;
    if (node.observationSource) {
      observationSources[node.observationSource] =
        (observationSources[node.observationSource] ?? 0) + 1;
    }
  }
  return { articleSources, observationSources };
}

function summaryProfile(profile: SearchProfile) {
  return {
    identityCacheHits: profile.identityCacheHits,
    extractedLinksCacheHits: profile.extractedLinksCacheHits,
    kiwixRequests: profile.kiwixRequests,
    kiwixCacheHits: profile.kiwixCacheHits,
    kiwixMs: profile.kiwixMs,
    apiRequests: profile.apiRequests,
  };
}

async function main(): Promise<void> {
  const totalStartedAt = performance.now();
  const mode = (process.env['WIKIPATH_MODULE31_MODE'] ?? 'kiwix-only') as Mode;
  if (mode !== 'kiwix-only' && mode !== 'hybrid') {
    throw new Error('WIKIPATH_MODULE31_MODE must be kiwix-only or hybrid');
  }
  const kiwixConfiguration = resolveKiwixConfiguration();
  if (!kiwixConfiguration.enabled || !kiwixConfiguration.available) {
    throw new Error('The existing Kiwix ZIM must be enabled and available');
  }
  if (mode === 'hybrid' && !resolveMediaWikiConfiguration().liveEnabled) {
    throw new Error(
      'Hybrid benchmark requires existing configured Live access',
    );
  }
  const liveRequestCap = Number(
    process.env['WIKIPATH_MODULE31_MAX_API_REQUESTS'] ??
      VALIDATED_WIKIMEDIA_LIMITS.maxRequests,
  );
  if (
    !Number.isSafeInteger(liveRequestCap) ||
    liveRequestCap < 1 ||
    liveRequestCap > VALIDATED_WIKIMEDIA_LIMITS.maxRequests
  ) {
    throw new Error(
      `WIKIPATH_MODULE31_MAX_API_REQUESTS must be between 1 and ${VALIDATED_WIKIMEDIA_LIMITS.maxRequests}`,
    );
  }
  const selectedPairIds = parseList(
    process.env['WIKIPATH_MODULE31_PAIRS'],
    PAIRS.map((pair) => pair.id),
  );
  const pairs = selectedPairIds.length
    ? PAIRS.filter((pair) => selectedPairIds.includes(pair.id))
    : [...PAIRS];
  const selectedBudgets = parseList(process.env['WIKIPATH_MODULE31_BUDGETS'], [
    '100',
    '500',
    '1000',
  ]).map(Number);
  const budgets = selectedBudgets.length ? selectedBudgets : [100, 500, 1_000];
  const selectedStages = parseList(process.env['WIKIPATH_MODULE31_STAGES'], [
    'cold',
    'sqlite-warm',
    'memory-warm',
  ]);
  const stages: CacheStage[] = selectedStages.length
    ? selectedStages
    : ['cold', 'sqlite-warm', 'memory-warm'];
  const rows: Array<Record<string, unknown>> = [];

  for (const pair of pairs) {
    for (const budget of budgets) {
      const databaseDirectory = mkdtempSync(
        join(tmpdir(), 'wikipath-module31-benchmark-'),
      );
      const databasePath = join(databaseDirectory, 'articles.sqlite');
      let warmProvider: ReturnType<typeof makeProvider> | undefined;
      let lastDatabaseBytes = 0;
      try {
        for (const stage of stages) {
          let runtime: ReturnType<typeof makeProvider>;
          if (stage === 'cold') {
            runtime = makeProvider(
              mode,
              databasePath,
              kiwixConfiguration,
              liveRequestCap,
            );
          } else if (stage === 'sqlite-warm') {
            runtime = makeProvider(
              mode,
              databasePath,
              kiwixConfiguration,
              liveRequestCap,
            );
            warmProvider = runtime;
          } else {
            if (!warmProvider) {
              throw new Error('memory-warm requires sqlite-warm first');
            }
            runtime = warmProvider;
          }

          const kiwixBefore = cacheCounterSnapshot(runtime.kiwixCache);
          const liveBefore = cacheCounterSnapshot(runtime.liveCache);
          const search = await runSearch(runtime.provider, pair, budget);
          const kiwixAfter = cacheCounterSnapshot(runtime.kiwixCache);
          const liveAfter = cacheCounterSnapshot(runtime.liveCache);
          lastDatabaseBytes = runtime.kiwixCache.getStats().databaseBytes;
          const kiwixSqliteHits =
            kiwixAfter.identityHits -
            kiwixBefore.identityHits +
            kiwixAfter.observationHits -
            kiwixBefore.observationHits +
            kiwixAfter.negativeIdentityHits -
            kiwixBefore.negativeIdentityHits;
          const allSqliteHits =
            kiwixSqliteHits +
            liveAfter.identityHits -
            liveBefore.identityHits +
            liveAfter.observationHits -
            liveBefore.observationHits +
            liveAfter.negativeIdentityHits -
            liveBefore.negativeIdentityHits;
          const allSqliteMisses =
            kiwixAfter.identityMisses -
            kiwixBefore.identityMisses +
            kiwixAfter.observationMisses -
            kiwixBefore.observationMisses +
            kiwixAfter.negativeIdentityMisses -
            kiwixBefore.negativeIdentityMisses +
            liveAfter.identityMisses -
            liveBefore.identityMisses +
            liveAfter.observationMisses -
            liveBefore.observationMisses +
            liveAfter.negativeIdentityMisses -
            liveBefore.negativeIdentityMisses;
          const sqliteLookups = allSqliteHits + allSqliteMisses;
          const memoryCacheHits = Math.max(
            0,
            search.result.metrics.cacheHits - allSqliteHits,
          );
          const sourceCountsForRun = sourceCounts(search.result);
          const row = {
            mode,
            implementation:
              process.env['WIKIPATH_MODULE31_IMPLEMENTATION'] ?? 'unlabelled',
            pair: pair.id,
            source: pair.source,
            target: pair.target,
            budget,
            benchmarkApiRequestCap: liveRequestCap,
            cacheStage: stage,
            status: search.result.status,
            durationMs: search.elapsedMs,
            timeToFirstTraversalEventMs: search.timeToFirstTraversalEventMs,
            visits: search.result.metrics.uniqueVisits,
            articlesPerSecond:
              search.elapsedMs > 0
                ? search.result.metrics.uniqueVisits /
                  (search.elapsedMs / 1_000)
                : 0,
            pathClicks: search.result.path?.pathClickCount ?? null,
            retrievalFailures: search.result.metrics.retrievalFailures,
            normalBacktracks: search.result.metrics.normalBacktracks,
            failedBranchReturns: search.result.metrics.failedBranchReturns,
            extractedOptions: search.result.metrics.optionsExtracted,
            examinedOptions: search.result.metrics.linksExamined,
            kiwixHttpRequests: search.result.profile.kiwixRequests,
            wikipediaApiRequests: search.result.metrics.networkRequests,
            cacheHits: search.result.metrics.cacheHits,
            memoryCacheHits,
            memoryCacheMisses: sqliteLookups,
            memoryCacheHitRatePercent:
              memoryCacheHits + sqliteLookups > 0
                ? (memoryCacheHits / (memoryCacheHits + sqliteLookups)) * 100
                : null,
            sqliteCacheHits: allSqliteHits,
            sqliteCacheMisses: allSqliteMisses,
            sqliteCacheHitRatePercent:
              sqliteLookups > 0 ? (allSqliteHits / sqliteLookups) * 100 : null,
            sqliteIdentityHits:
              kiwixAfter.identityHits -
              kiwixBefore.identityHits +
              liveAfter.identityHits -
              liveBefore.identityHits,
            sqliteObservationHits:
              kiwixAfter.observationHits -
              kiwixBefore.observationHits +
              liveAfter.observationHits -
              liveBefore.observationHits,
            sqliteNegativeIdentityHits:
              kiwixAfter.negativeIdentityHits -
              kiwixBefore.negativeIdentityHits +
              liveAfter.negativeIdentityHits -
              liveBefore.negativeIdentityHits,
            sqliteNegativeIdentityMisses:
              kiwixAfter.negativeIdentityMisses -
              kiwixBefore.negativeIdentityMisses +
              liveAfter.negativeIdentityMisses -
              liveBefore.negativeIdentityMisses,
            sqliteIdentityMisses:
              kiwixAfter.identityMisses -
              kiwixBefore.identityMisses +
              liveAfter.identityMisses -
              liveBefore.identityMisses,
            sqliteObservationMisses:
              kiwixAfter.observationMisses -
              kiwixBefore.observationMisses +
              liveAfter.observationMisses -
              liveBefore.observationMisses,
            peakRssBytes: search.peakRssBytes,
            rssDeltaPeakBytes: search.peakRssBytes - search.startingRssBytes,
            profile: summaryProfile(search.result.profile),
            sourceCounts: sourceCountsForRun,
            path: pathEvidence(search.result),
            reason: search.result.reason,
            sqliteDatabaseBytes: lastDatabaseBytes,
          };
          rows.push(row);
          process.stdout.write(`${JSON.stringify({ progress: row })}\n`);

          if (stage === 'cold') closeCaches(runtime);
          if (mode === 'hybrid' && search.result.metrics.networkRequests > 0) {
            // Each scenario uses a fresh scheduler/cache; keep the same
            // one-second minimum interval between scenario schedulers too.
            await pause(1_000);
          }
        }
        if (warmProvider) closeCaches(warmProvider);
      } finally {
        rmSync(databaseDirectory, { recursive: true, force: true });
      }
    }
  }
  process.stdout.write(
    `${JSON.stringify(
      {
        benchmark: 'Module 3.1 retrieval pipeline',
        implementation:
          process.env['WIKIPATH_MODULE31_IMPLEMENTATION'] ?? 'unlabelled',
        mode,
        dataset: kiwixConfiguration.bookName,
        snapshotVersion: kiwixConfiguration.snapshotVersion,
        budgets,
        benchmarkApiRequestCap: liveRequestCap,
        cacheStages: stages,
        totalExecutionMs: performance.now() - totalStartedAt,
        rows,
      },
      null,
      2,
    )}\n`,
  );
}

try {
  await main();
} catch (error: unknown) {
  process.stderr.write(
    `${error instanceof Error ? error.message : 'Pipeline benchmark failed'}\n`,
  );
  process.exitCode = 1;
}
