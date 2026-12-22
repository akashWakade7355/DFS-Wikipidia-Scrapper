import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { KiwixGraphProvider } from '../src/providers/kiwix-graph-provider.js';
import { KiwixPrototypeProvider } from '../src/providers/kiwix-prototype-provider.js';
import { MediaWikiProvider } from '../src/providers/mediawiki-provider.js';
import { SqliteArticleCache } from '../src/services/sqlite-article-cache.js';
import {
  createConfiguredMediaWikiScheduler,
  resolveKiwixConfiguration,
  resolveMediaWikiConfiguration,
} from '../src/services/wikipedia-config.js';

const SAMPLE = [
  'Computer',
  'Computer science',
  'Internet',
  'Ada Lovelace',
  'Mount Everest',
];
const FALLBACK_TITLE = 'Mount Everest';
const articleUrl = (title: string) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;

interface Retrieval {
  title: string;
  source: string;
  elapsedMs: number;
  networkRequests: number;
  cacheHits: number;
  kiwixRequests: number;
  kiwixCacheHits: number;
  options: number | null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const lower = sorted[middle - 1];
  const upper = sorted[middle];
  if (upper === undefined) return 0;
  return sorted.length % 2 === 0 && lower !== undefined
    ? (lower + upper) / 2
    : upper;
}

function summary(rows: Retrieval[]) {
  const times = rows.map((row) => row.elapsedMs);
  return {
    articles: rows.length,
    averageMs: times.length
      ? times.reduce((total, value) => total + value, 0) / times.length
      : 0,
    medianMs: median(times),
    networkRequests: rows.reduce(
      (total, row) => total + row.networkRequests,
      0,
    ),
    cacheHits: rows.reduce((total, row) => total + row.cacheHits, 0),
    cacheHitPercent: rows.length
      ? (rows.reduce((total, row) => total + row.cacheHits, 0) /
          (rows.length * 2)) *
        100
      : 0,
    kiwixRequests: rows.reduce((total, row) => total + row.kiwixRequests, 0),
    kiwixCacheHits: rows.reduce((total, row) => total + row.kiwixCacheHits, 0),
  };
}

function makeCache(
  databasePath: string,
  source: string,
  sourceVersion: string,
): SqliteArticleCache {
  return new SqliteArticleCache({
    databasePath,
    source,
    sourceVersion,
    maxBytes: 1_073_741_824,
    ttlMs: 24 * 60 * 60 * 1_000,
  });
}

function makeHybrid(
  kiwixConfiguration: ReturnType<typeof resolveKiwixConfiguration>,
  cachePath: string,
): {
  provider: KiwixGraphProvider;
  kiwixCache: SqliteArticleCache;
  liveCache: SqliteArticleCache;
} {
  const kiwixCache = makeCache(
    cachePath,
    `kiwix:${kiwixConfiguration.bookName}`,
    kiwixConfiguration.snapshotVersion!,
  );
  const liveCache = makeCache(
    cachePath,
    'live-wikipedia',
    'mediawiki-action-parse-v1',
  );
  const provider = new KiwixGraphProvider({
    local: new KiwixPrototypeProvider({
      baseUrl: kiwixConfiguration.baseUrl,
      bookName: kiwixConfiguration.bookName,
    }),
    baseUrl: kiwixConfiguration.baseUrl,
    bookName: kiwixConfiguration.bookName,
    snapshotVersion: kiwixConfiguration.snapshotVersion!,
    live: new MediaWikiProvider({
      scheduler: createConfiguredMediaWikiScheduler(),
      persistentCache: liveCache,
    }),
    liveEnabled: true,
    persistentCache: kiwixCache,
  });
  return { provider, kiwixCache, liveCache };
}

async function retrieve(
  provider: KiwixGraphProvider | MediaWikiProvider,
  title: string,
): Promise<Retrieval> {
  const startedAt = performance.now();
  const identity = await provider.resolveArticle(articleUrl(title));
  const observation = await provider.getOutgoingOptions(identity.value);
  const elapsedMs = performance.now() - startedAt;
  return {
    title,
    source:
      observation.value.dataSource ?? identity.value.dataSource ?? 'unknown',
    elapsedMs,
    networkRequests: identity.networkRequests + observation.networkRequests,
    cacheHits: identity.cacheHits + observation.cacheHits,
    kiwixRequests:
      (identity.profile?.kiwixRequests ?? 0) +
      (observation.profile?.kiwixRequests ?? 0),
    kiwixCacheHits:
      (identity.profile?.kiwixCacheHits ?? 0) +
      (observation.profile?.kiwixCacheHits ?? 0),
    options: observation.value.outgoingOptionCount,
  };
}

async function main(): Promise<void> {
  const startedAt = performance.now();
  const liveConfiguration = resolveMediaWikiConfiguration();
  const kiwixConfiguration = resolveKiwixConfiguration();
  if (!liveConfiguration.liveEnabled) {
    throw new Error(
      'Live Wikipedia is disabled; the fallback baseline cannot run',
    );
  }
  if (!kiwixConfiguration.enabled || !kiwixConfiguration.available) {
    throw new Error('The existing Kiwix ZIM is not enabled or available');
  }

  const databaseDirectory = mkdtempSync(
    join(homedir(), 'WikiPathData', 'database', 'module3-benchmark-'),
  );
  const databasePath = join(databaseDirectory, 'articles.sqlite');
  const rows: Record<string, Retrieval[]> = {
    directLiveCold: [],
    kiwixCold: [],
    kiwixWarmMemory: [],
    kiwixWarmSqlite: [],
  };
  let kiwixCache: SqliteArticleCache | null = null;
  let liveCache: SqliteArticleCache | null = null;
  let databaseBytes = 0;
  let cacheStats: {
    kiwixArticles: number;
    kiwixObservations: number;
    liveArticles: number;
    liveObservations: number;
  } | null = null;
  try {
    const directLive = new MediaWikiProvider({
      scheduler: createConfiguredMediaWikiScheduler(),
    });
    for (const title of SAMPLE) {
      rows.directLiveCold.push(await retrieve(directLive, title));
    }

    const first = makeHybrid(kiwixConfiguration, databasePath);
    kiwixCache = first.kiwixCache;
    liveCache = first.liveCache;
    for (const title of SAMPLE) {
      const row = await retrieve(first.provider, title);
      rows.kiwixCold.push(row);
    }
    for (const title of SAMPLE.slice(0, 4)) {
      rows.kiwixWarmMemory.push(await retrieve(first.provider, title));
    }
    const fallbackCold = rows.kiwixCold.find(
      (row) => row.title === FALLBACK_TITLE,
    )!;
    const warmFallbackMemory = await retrieve(first.provider, FALLBACK_TITLE);
    kiwixCache.close();
    liveCache.close();
    kiwixCache = null;
    liveCache = null;

    const restarted = makeHybrid(kiwixConfiguration, databasePath);
    kiwixCache = restarted.kiwixCache;
    liveCache = restarted.liveCache;
    for (const title of SAMPLE.slice(0, 4)) {
      rows.kiwixWarmSqlite.push(await retrieve(restarted.provider, title));
    }
    const fallbackResult: Record<string, unknown> = {
      title: FALLBACK_TITLE,
      cold: fallbackCold,
      warmMemory: warmFallbackMemory,
    };
    cacheStats = {
      kiwixArticles: kiwixCache.getStats().articles,
      kiwixObservations: kiwixCache.getStats().observations,
      liveArticles: liveCache.getStats().articles,
      liveObservations: liveCache.getStats().observations,
    };
    kiwixCache.close();
    liveCache.close();
    kiwixCache = null;
    liveCache = null;

    const fallbackRestart = makeHybrid(kiwixConfiguration, databasePath);
    const warmFallbackSqlite = await retrieve(
      fallbackRestart.provider,
      FALLBACK_TITLE,
    );
    fallbackResult['warmSqlite'] = warmFallbackSqlite;
    fallbackResult['sourceAfterFallback'] = warmFallbackSqlite.source;
    fallbackRestart.kiwixCache.close();
    fallbackRestart.liveCache.close();
    databaseBytes = statSync(databasePath).size;

    const directLiveSummary = summary(rows.directLiveCold);
    const localSummary = summary(
      rows.kiwixCold.filter((row) => row.source === 'kiwix'),
    );
    const warmSqliteSummary = summary(rows.kiwixWarmSqlite);
    const warmMemorySummary = summary(rows.kiwixWarmMemory);
    const localBaselineRequests =
      rows.kiwixCold.filter((row) => row.source === 'kiwix').length * 2;
    const fallbackRequests = rows.kiwixCold
      .filter((row) => row.source !== 'kiwix')
      .reduce((total, row) => total + row.networkRequests, 0);
    const hybridColdRequests = rows.kiwixCold.reduce(
      (total, row) => total + row.networkRequests,
      0,
    );
    const expectedDirectRequests = directLiveSummary.networkRequests;
    const speedup =
      localSummary.averageMs > 0
        ? directLiveSummary.averageMs / localSummary.averageMs
        : null;

    process.stdout.write(
      JSON.stringify(
        {
          benchmark: 'Module 3 source-aware Kiwix integration',
          sample: SAMPLE,
          dataset: {
            bookName: kiwixConfiguration.bookName,
            snapshotVersion: kiwixConfiguration.snapshotVersion,
            bytes: statSync(kiwixConfiguration.zimPath).size,
          },
          directLiveCold: directLiveSummary,
          kiwixColdLocal: localSummary,
          kiwixWarmSqlite: warmSqliteSummary,
          kiwixWarmMemory: warmMemorySummary,
          kiwixCoverage: {
            localArticles: rows.kiwixCold.filter(
              (row) => row.source === 'kiwix',
            ).length,
            sampleArticles: SAMPLE.length,
            samplePercent:
              (rows.kiwixCold.filter((row) => row.source === 'kiwix').length /
                SAMPLE.length) *
              100,
            sources: Object.fromEntries(
              rows.kiwixCold.map((row) => [row.title, row.source]),
            ),
          },
          fallback: fallbackResult,
          apiRequestComparison: {
            measuredDirectLiveRequests: expectedDirectRequests,
            measuredHybridColdRequests: hybridColdRequests,
            measuredRequestsAvoided: Math.max(
              0,
              expectedDirectRequests - hybridColdRequests,
            ),
            reductionPercent:
              expectedDirectRequests > 0
                ? ((expectedDirectRequests - hybridColdRequests) /
                    expectedDirectRequests) *
                  100
                : 0,
            localArticleTwoRequestBaseline: localBaselineRequests,
            fallbackRequests,
          },
          speedImprovementMultiplier: speedup,
          sqliteDatabaseBytes: databaseBytes,
          sqliteSourceRows: cacheStats,
          totalBenchmarkMs: performance.now() - startedAt,
          note: 'All Live requests used the configured scheduler, contact-identifying User-Agent, one-request-at-a-time pacing, retry, timeout, request-count, and response-size protections.',
        },
        null,
        2,
      ) + '\n',
    );
  } finally {
    kiwixCache?.close();
    liveCache?.close();
    rmSync(databaseDirectory, { recursive: true, force: true });
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : 'Benchmark failed'}\n`,
  );
  process.exitCode = 1;
});
