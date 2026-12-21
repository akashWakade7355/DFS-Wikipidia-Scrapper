import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SearchInputSchema } from '@wikipath/shared';
import { runDepthFirstSearch } from '../src/algorithms/dfs.js';
import { FixtureProvider } from '../src/providers/fixture-provider.js';
import type { GraphProvider } from '../src/providers/graph-provider.js';
import { backtrackingFixture } from '../src/providers/fixtures.js';
import { MediaWikiProvider } from '../src/providers/mediawiki-provider.js';
import {
  createConfiguredMediaWikiScheduler,
  resolveMediaWikiConfiguration,
} from '../src/services/wikipedia-config.js';
import { SqliteArticleCache } from '../src/services/sqlite-article-cache.js';

const ARTICLE_SAMPLE = [
  'Computer',
  'Computer science',
  'Artificial intelligence',
] as const;
const childMode = process.argv[2] === '--worker';
const articleUrl = (title: string) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;

interface TimedRetrieval {
  title: string;
  retrievalMs: number;
  apiRequests: number;
  cacheHits: number;
  extractionState: string;
  linkCount: number;
}

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function median(values: number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}

function summarize(entries: TimedRetrieval[]) {
  const lookups = entries.length * 2;
  const apiRequests = entries.reduce(
    (sum, entry) => sum + entry.apiRequests,
    0,
  );
  const cacheHits = entries.reduce((sum, entry) => sum + entry.cacheHits, 0);
  const cacheMisses = Math.max(0, lookups - cacheHits);
  const times = entries.map((entry) => entry.retrievalMs);
  return {
    articleCount: entries.length,
    retrievalAverageMs: average(times),
    retrievalMedianMs: median(times),
    apiRequests,
    cacheHits,
    cacheMisses,
    cacheHitPercentage: lookups === 0 ? 0 : (cacheHits / lookups) * 100,
    totalArticleLookups: lookups,
    perArticle: entries,
  };
}

async function retrieveSample(
  provider: MediaWikiProvider,
): Promise<TimedRetrieval[]> {
  const results: TimedRetrieval[] = [];
  for (const title of ARTICLE_SAMPLE) {
    const startedAt = performance.now();
    const identity = await provider.resolveArticle(articleUrl(title));
    const observation = await provider.getOutgoingOptions(identity.value);
    if (observation.value.extractionState !== 'complete') {
      throw new Error(
        `${title} had ${observation.value.extractionState} link extraction; the benchmark requires a complete observation.`,
      );
    }
    results.push({
      title,
      retrievalMs: performance.now() - startedAt,
      apiRequests: identity.networkRequests + observation.networkRequests,
      cacheHits: identity.cacheHits + observation.cacheHits,
      extractionState: observation.value.extractionState,
      linkCount: observation.value.options.length,
    });
  }
  return results;
}

async function runWorker(mode: 'cold' | 'warm') {
  const configuration = resolveMediaWikiConfiguration();
  const cache = new SqliteArticleCache({
    databasePath: configuration.articleCachePath,
    maxBytes: configuration.articleCacheMaxBytes,
    ttlMs: configuration.articleCacheTtlMs,
  });
  const provider = new MediaWikiProvider({
    runId: `sqlite-cache-benchmark-${mode}`,
    scheduler: createConfiguredMediaWikiScheduler(),
    persistentCache: cache,
  });

  try {
    if (mode === 'cold') {
      const initial = cache.getStats();
      if (
        initial.articles ||
        initial.observations ||
        initial.links ||
        initial.redirects
      ) {
        throw new Error('Cold benchmark database is not empty.');
      }
      const entries = await retrieveSample(provider);
      process.stdout.write(
        JSON.stringify({
          mode,
          cold: summarize(entries),
          stats: cache.getStats(),
        }),
      );
      return;
    }

    const sqliteEntries = await retrieveSample(provider);
    if (
      sqliteEntries.some(
        (entry) => entry.apiRequests !== 0 || entry.cacheHits !== 2,
      )
    ) {
      throw new Error(
        'Warm SQLite stage did not produce six zero-request cache hits.',
      );
    }
    const memoryEntries = await retrieveSample(provider);
    if (
      memoryEntries.some(
        (entry) => entry.apiRequests !== 0 || entry.cacheHits !== 2,
      )
    ) {
      throw new Error(
        'Warm memory stage did not produce six zero-request cache hits.',
      );
    }
    process.stdout.write(
      JSON.stringify({
        mode,
        warmSqlite: summarize(sqliteEntries),
        warmMemory: summarize(memoryEntries),
        stats: cache.getStats(),
      }),
    );
  } finally {
    cache.close();
  }
}

function deterministicProvider(cached: boolean): GraphProvider {
  const fixture = new FixtureProvider(backtrackingFixture);
  return {
    kind: 'fixture',
    resolveArticle: (reference, signal) =>
      fixture.resolveArticle(reference, signal),
    getOutgoingOptions: async (article, signal) => {
      const result = await fixture.getOutgoingOptions(article, signal);
      return {
        ...result,
        value: {
          ...result.value,
          providerKind: cached ? 'cached' : 'fixture',
        },
        cacheHits: cached ? result.cacheHits + 1 : result.cacheHits,
      };
    },
  };
}

async function verifyDfsReplay() {
  const input = SearchInputSchema.parse({
    sourceUrl: articleUrl('Source'),
    targetUrl: articleUrl('Destination'),
    maxArticles: 5,
  });
  const uncached = await runDepthFirstSearch(
    deterministicProvider(false),
    input,
    {
      jobId: 'sqlite-cache-dfs-uncached',
    },
  );
  const cached = await runDepthFirstSearch(deterministicProvider(true), input, {
    jobId: 'sqlite-cache-dfs-cached',
  });
  const signature = (result: typeof uncached) => ({
    status: result.status,
    visitSequence: result.visitSequence,
    optionsByNode: result.optionsByNode,
    normalBacktracks: result.metrics.normalBacktracks,
    failedBranchReturns: result.metrics.failedBranchReturns,
    path: result.path,
  });
  const identical =
    JSON.stringify(signature(uncached)) === JSON.stringify(signature(cached));
  if (!identical) throw new Error('Cached and uncached DFS replay differs.');
  return {
    identical,
    visitSequence: cached.visitSequence,
    normalBacktracks: cached.metrics.normalBacktracks,
    orderedOptionCounts: Object.fromEntries(
      Object.entries(cached.optionsByNode).map(([pageId, options]) => [
        pageId,
        options.map((option) => option.orderIndex),
      ]),
    ),
    exactPath: cached.path?.steps.map((step) => ({
      fromTitle: step.from.title,
      observedLabel: step.observedLabel,
      originalHref: step.originalHref,
      toTitle: step.next.title,
    })),
  };
}

async function runParent() {
  const configuration = resolveMediaWikiConfiguration();
  if (!configuration.liveEnabled) {
    throw new Error(
      'Live Wikipedia is disabled. Configure an operator contact and enable live requests before running this benchmark.',
    );
  }
  if (existsSync(configuration.articleCachePath)) {
    throw new Error(
      'The configured SQLite database already exists. The benchmark refuses to reuse or overwrite it; set WIKIPATH_ARTICLE_CACHE_DB_PATH to a new external path.',
    );
  }

  const startedAt = performance.now();
  const scriptPath = fileURLToPath(import.meta.url);
  const child = (mode: 'cold' | 'warm') => {
    const result = spawnSync(
      process.execPath,
      ['--import', 'tsx', scriptPath, '--worker', mode],
      { encoding: 'utf8', env: process.env, cwd: process.cwd() },
    );
    if (result.status !== 0) {
      throw new Error(
        `Benchmark worker ${mode} failed: ${result.stderr.trim() || result.stdout.trim() || 'unknown error'}`,
      );
    }
    return JSON.parse(result.stdout) as Record<string, unknown>;
  };

  const cold = child('cold');
  const warm = child('warm');
  const coldResults = cold['cold'] as ReturnType<typeof summarize>;
  const warmSqliteResults = warm['warmSqlite'] as ReturnType<typeof summarize>;
  const warmMemoryResults = warm['warmMemory'] as ReturnType<typeof summarize>;
  const speedup = (averageMs: number) =>
    averageMs > 0 ? coldResults.retrievalAverageMs / averageMs : null;
  const requestReduction = (requests: number) =>
    coldResults.apiRequests > 0
      ? ((coldResults.apiRequests - requests) / coldResults.apiRequests) * 100
      : 0;
  const dfsReplay = await verifyDfsReplay();
  const totalBenchmarkExecutionMs = performance.now() - startedAt;
  process.stdout.write(
    `${JSON.stringify(
      {
        sample: ARTICLE_SAMPLE,
        totalBenchmarkExecutionMs,
        comparison: [
          {
            scenario: 'Cold cache (direct Wikipedia)',
            ...coldResults,
            speedupVsCold: 1,
            apiRequestReductionPercentage: 0,
          },
          {
            scenario: 'Warm SQLite (fresh backend-process worker)',
            ...warmSqliteResults,
            speedupVsCold: speedup(warmSqliteResults.retrievalAverageMs),
            apiRequestReductionPercentage: requestReduction(
              warmSqliteResults.apiRequests,
            ),
          },
          {
            scenario: 'Warm memory (same backend-process worker)',
            ...warmMemoryResults,
            speedupVsCold: speedup(warmMemoryResults.retrievalAverageMs),
            apiRequestReductionPercentage: requestReduction(
              warmMemoryResults.apiRequests,
            ),
          },
        ],
        database: warm['stats'],
        dfsReplay,
        methodology:
          'Cold and restarted stages run in separate fresh Node worker processes with the same three articles. The warm worker first reads SQLite, then repeats in the same process to measure memory. All requests use the existing MediaWiki scheduler and its configured pacing, timeout, retry, request and response limits. DFS replay uses one unchanged deterministic backtracking fixture observation set in both modes.',
      },
      null,
      2,
    )}\n`,
  );
}

if (childMode) {
  const mode = process.argv[3];
  if (mode !== 'cold' && mode !== 'warm') {
    throw new Error('Unknown SQLite cache benchmark worker mode');
  }
  await runWorker(mode);
} else if (process.argv[2] === '--replay-only') {
  process.stdout.write(`${JSON.stringify(await verifyDfsReplay(), null, 2)}\n`);
} else {
  await runParent();
}
