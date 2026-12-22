import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { SearchInputSchema } from '@wikipath/shared';
import { runDepthFirstSearch } from '../src/algorithms/dfs.js';
import { KiwixGraphProvider } from '../src/providers/kiwix-graph-provider.js';
import { KiwixPrototypeProvider } from '../src/providers/kiwix-prototype-provider.js';
import { MediaWikiProvider } from '../src/providers/mediawiki-provider.js';
import type { GraphProvider } from '../src/providers/graph-provider.js';
import type { TraversalEvent } from '@wikipath/shared';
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
  {
    id: 'python-machine-learning',
    source: 'Python (programming language)',
    target: 'Machine learning',
  },
  { id: 'apollo-moon', source: 'Apollo 11', target: 'Moon' },
  {
    id: 'world-war-united-nations',
    source: 'World War II',
    target: 'United Nations',
  },
] as const;

const MODULE5_PAIRS = [
  { id: 'india-ai', source: 'India', target: 'Artificial intelligence' },
  {
    id: 'einstein-computer-science',
    source: 'Albert Einstein',
    target: 'Computer science',
  },
  { id: 'cricket-physics', source: 'Cricket', target: 'Physics' },
  { id: 'sahara-cryptography', source: 'Sahara', target: 'Cryptography' },
  { id: 'mona-lisa-graph-theory', source: 'Mona Lisa', target: 'Graph theory' },
] as const;

type SourceMode = 'kiwix-only' | 'hybrid';
type CacheStage = 'cold' | 'sqlite-warm' | 'memory-warm';
type TraversalMode = 'strict' | 'guided';

interface Scenario {
  sourceMode: SourceMode;
  traversalMode: TraversalMode;
  pairId: (typeof PAIRS)[number]['id'];
  budget: number;
  stage: CacheStage;
  databasePath: string;
  apiRequestCap: number;
}

interface CacheSnapshot {
  identityHits: number;
  identityMisses: number;
  observationHits: number;
  observationMisses: number;
  negativeIdentityHits: number;
  negativeIdentityMisses: number;
}

function titleUrl(title: string): string {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
}

function commaSeparated(value: string | undefined): string[] {
  return (
    value
      ?.split(',')
      .map((item) => item.trim())
      .filter(Boolean) ?? []
  );
}

function snapshot(cache: SqliteArticleCache): CacheSnapshot {
  const stats = cache.getStats();
  return {
    identityHits: stats.identityHits,
    identityMisses: stats.identityMisses,
    observationHits: stats.observationHits,
    observationMisses: stats.observationMisses,
    negativeIdentityHits: stats.negativeIdentityHits,
    negativeIdentityMisses: stats.negativeIdentityMisses,
  };
}

function diff(after: CacheSnapshot, before: CacheSnapshot): CacheSnapshot {
  return {
    identityHits: after.identityHits - before.identityHits,
    identityMisses: after.identityMisses - before.identityMisses,
    observationHits: after.observationHits - before.observationHits,
    observationMisses: after.observationMisses - before.observationMisses,
    negativeIdentityHits:
      after.negativeIdentityHits - before.negativeIdentityHits,
    negativeIdentityMisses:
      after.negativeIdentityMisses - before.negativeIdentityMisses,
  };
}

function add(left: CacheSnapshot, right: CacheSnapshot): CacheSnapshot {
  return {
    identityHits: left.identityHits + right.identityHits,
    identityMisses: left.identityMisses + right.identityMisses,
    observationHits: left.observationHits + right.observationHits,
    observationMisses: left.observationMisses + right.observationMisses,
    negativeIdentityHits:
      left.negativeIdentityHits + right.negativeIdentityHits,
    negativeIdentityMisses:
      left.negativeIdentityMisses + right.negativeIdentityMisses,
  };
}

function createProvider(
  scenario: Scenario,
  configuration: ReturnType<typeof resolveKiwixConfiguration>,
) {
  const liveConfiguration = resolveMediaWikiConfiguration(
    scenario.sourceMode === 'kiwix-only'
      ? { WIKIPATH_WIKIMEDIA_LIVE: 'false' }
      : undefined,
  );
  const kiwixCache = new SqliteArticleCache({
    databasePath: scenario.databasePath,
    maxBytes: liveConfiguration.articleCacheMaxBytes,
    ttlMs: liveConfiguration.articleCacheTtlMs,
    source: `kiwix:${configuration.bookName}`,
    sourceVersion: configuration.snapshotVersion!,
  });
  const liveCache = new SqliteArticleCache({
    databasePath: scenario.databasePath,
    maxBytes: liveConfiguration.articleCacheMaxBytes,
    ttlMs: liveConfiguration.articleCacheTtlMs,
    source: 'live-wikipedia',
    sourceVersion: WIKIPEDIA_DATA_SOURCE_VERSION,
    extractionSchemaVersion: ARTICLE_EXTRACTION_SCHEMA_VERSION,
  });
  const scheduler = new WikipediaRequestScheduler({
    ...liveConfiguration,
    limits: {
      ...liveConfiguration.limits,
      maxRequests: Math.min(
        scenario.apiRequestCap,
        VALIDATED_WIKIMEDIA_LIMITS.maxRequests,
      ),
    },
  });
  const live = new MediaWikiProvider({
    scheduler,
    persistentCache: liveCache,
  });
  const provider: GraphProvider = new KiwixGraphProvider({
    local: new KiwixPrototypeProvider({
      baseUrl: configuration.baseUrl,
      bookName: configuration.bookName,
    }),
    baseUrl: configuration.baseUrl,
    bookName: configuration.bookName,
    snapshotVersion: configuration.snapshotVersion!,
    live,
    liveEnabled: scenario.sourceMode === 'hybrid',
    persistentCache: kiwixCache,
  });
  return { provider, kiwixCache, liveCache };
}

async function runOne(
  provider: GraphProvider,
  pair: (typeof PAIRS)[number],
  scenario: Scenario,
) {
  let timeToFirstTraversalEventMs: number | null = null;
  let peakRssBytes = process.memoryUsage().rss;
  const startingRssBytes = peakRssBytes;
  const startedAt = performance.now();
  const sampler = setInterval(() => {
    peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
  }, 5);
  try {
    const result = await runDepthFirstSearch(
      provider,
      SearchInputSchema.parse({
        sourceUrl: titleUrl(pair.source),
        targetUrl: titleUrl(pair.target),
        maxArticles: scenario.budget,
        traversalMode: scenario.traversalMode,
      }),
      {
        maxDurationMs: 180_000,
        onEvent(event: TraversalEvent) {
          if (
            event.kind === 'node_entered' &&
            timeToFirstTraversalEventMs === null
          ) {
            timeToFirstTraversalEventMs = performance.now() - startedAt;
          }
        },
      },
    );
    peakRssBytes = Math.max(peakRssBytes, process.memoryUsage().rss);
    return {
      result,
      durationMs: performance.now() - startedAt,
      timeToFirstTraversalEventMs,
      peakRssBytes,
      startingRssBytes,
    };
  } finally {
    clearInterval(sampler);
  }
}

function sourceCounts(result: Awaited<ReturnType<typeof runOne>>['result']) {
  const counts: Record<string, number> = {};
  for (const node of result.nodes) {
    const source =
      node.observationSource ?? node.article.dataSource ?? 'unknown';
    counts[source] = (counts[source] ?? 0) + 1;
  }
  return counts;
}

function makeRow(
  scenario: Scenario,
  pair: (typeof PAIRS)[number],
  measured: Awaited<ReturnType<typeof runOne>>,
  cacheStats: CacheSnapshot,
  memoryCacheHits: number,
  databaseBytes: number,
) {
  const sqliteCacheHits =
    cacheStats.identityHits +
    cacheStats.observationHits +
    cacheStats.negativeIdentityHits;
  const sqliteCacheMisses =
    cacheStats.identityMisses +
    cacheStats.observationMisses +
    cacheStats.negativeIdentityMisses;
  const sqliteLookups = sqliteCacheHits + sqliteCacheMisses;
  const result = measured.result;
  const pathEvidenceVerified = result.path
    ? result.path.steps.every((step) => {
        const observedOption = result.optionsByNode[step.from.pageId]?.find(
          (option) => option.optionId === step.optionId,
        );
        const sourceNode = result.nodes.find(
          (node) => node.nodeId === step.from.pageId,
        );
        return (
          observedOption?.targetPageId === step.next.pageId &&
          observedOption.observedLabel === step.observedLabel &&
          observedOption.originalHref === step.originalHref &&
          sourceNode?.observationSource === step.observationSource &&
          (sourceNode.snapshotVersion ?? null) ===
            (step.snapshotVersion ?? null)
        );
      })
    : null;
  return {
    sourceMode: scenario.sourceMode,
    traversalMode: scenario.traversalMode,
    pair: pair.id,
    source: pair.source,
    target: pair.target,
    budget: scenario.budget,
    cacheStage: scenario.stage,
    status: result.status,
    canonicalSource: result.source
      ? { title: result.source.title, pageId: result.source.pageId }
      : null,
    canonicalTarget: result.target
      ? { title: result.target.title, pageId: result.target.pageId }
      : null,
    durationMs: measured.durationMs,
    timeToFirstTraversalEventMs: measured.timeToFirstTraversalEventMs,
    visits: result.metrics.uniqueVisits,
    articlesPerSecond:
      measured.durationMs > 0
        ? result.metrics.uniqueVisits / (measured.durationMs / 1_000)
        : 0,
    backtracks: result.metrics.normalBacktracks,
    failedBranchReturns: result.metrics.failedBranchReturns,
    pathLength: result.path?.pathClickCount ?? null,
    pathEvidenceVerified,
    kiwixHttpRequests: result.profile.kiwixRequests,
    wikipediaApiRequests: result.metrics.networkRequests,
    memoryCacheHits,
    memoryCacheMisses: sqliteLookups,
    memoryCacheHitRatePercent:
      memoryCacheHits + sqliteLookups > 0
        ? (memoryCacheHits / (memoryCacheHits + sqliteLookups)) * 100
        : null,
    sqliteCacheHits,
    sqliteCacheMisses,
    sqliteCacheHitRatePercent:
      sqliteLookups > 0 ? (sqliteCacheHits / sqliteLookups) * 100 : null,
    relevanceScoringMs: result.profile.relevanceScoringMs,
    peakRssBytes: measured.peakRssBytes,
    rssDeltaPeakBytes: measured.peakRssBytes - measured.startingRssBytes,
    retrievalFailures: result.metrics.retrievalFailures,
    sourceCounts: sourceCounts(result),
    sqliteDatabaseBytes: databaseBytes,
    reason: result.reason,
    pathEvidence:
      result.path?.steps.map((step) => ({
        from: step.from.title,
        label: step.observedLabel,
        originalHref: step.originalHref,
        next: step.next.title,
        observationSource: step.observationSource ?? null,
        snapshotVersion: step.snapshotVersion ?? null,
      })) ?? null,
  };
}

async function runWorker(scenario: Scenario) {
  const pair = [...PAIRS, ...MODULE5_PAIRS].find(
    (candidate) => candidate.id === scenario.pairId,
  );
  const configuration = resolveKiwixConfiguration();
  if (!pair || !configuration.enabled || !configuration.available) {
    throw new Error('The existing configured Kiwix dataset is unavailable');
  }
  const runtime = createProvider(scenario, configuration);
  let cachesClosed = false;
  try {
    if (scenario.stage === 'memory-warm') {
      await runOne(runtime.provider, pair, scenario);
      if (global.gc) global.gc();
    }
    const kiwixBefore = snapshot(runtime.kiwixCache);
    const liveBefore = snapshot(runtime.liveCache);
    const measured = await runOne(runtime.provider, pair, scenario);
    const kiwixAfter = snapshot(runtime.kiwixCache);
    const liveAfter = snapshot(runtime.liveCache);
    const sqlite = add(
      diff(kiwixAfter, kiwixBefore),
      diff(liveAfter, liveBefore),
    );
    const sqliteHits =
      sqlite.identityHits +
      sqlite.observationHits +
      sqlite.negativeIdentityHits;
    const memoryCacheHits = Math.max(
      0,
      measured.result.profile.identityCacheHits +
        measured.result.profile.extractedLinksCacheHits -
        sqliteHits,
    );
    for (const cache of [runtime.kiwixCache, runtime.liveCache]) cache.close();
    cachesClosed = true;
    const databaseBytes = [
      scenario.databasePath,
      `${scenario.databasePath}-wal`,
      `${scenario.databasePath}-shm`,
    ].reduce(
      (total, filePath) =>
        total + (existsSync(filePath) ? statSync(filePath).size : 0),
      0,
    );
    return makeRow(
      scenario,
      pair,
      measured,
      sqlite,
      memoryCacheHits,
      databaseBytes,
    );
  } finally {
    if (!cachesClosed) {
      runtime.kiwixCache.close();
      runtime.liveCache.close();
    }
  }
}

function workerScenario(): Scenario {
  const raw = process.argv[3];
  if (!raw) throw new Error('The benchmark worker requires one JSON scenario');
  return JSON.parse(raw) as Scenario;
}

function runIsolated(scenario: Scenario) {
  const scriptPath = fileURLToPath(import.meta.url);
  const child = spawnSync(
    process.execPath,
    [
      '--expose-gc',
      '--import',
      'tsx',
      scriptPath,
      '--worker',
      JSON.stringify(scenario),
    ],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, env: process.env },
  );
  if (child.status !== 0) {
    throw new Error(
      `Isolated ${scenario.traversalMode}/${scenario.sourceMode}/${scenario.pairId}/${scenario.budget}/${scenario.stage} worker failed: ${child.stderr || child.stdout}`,
    );
  }
  return JSON.parse(child.stdout.trim()) as Record<string, unknown>;
}

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
}

async function main() {
  const startedAt = performance.now();
  const configuration = resolveKiwixConfiguration();
  const liveConfiguration = resolveMediaWikiConfiguration();
  if (!configuration.enabled || !configuration.available) {
    throw new Error('Enable the existing Kiwix dataset before benchmarking');
  }
  const apiRequestCap = Number(
    process.env['WIKIPATH_MODULE5_MAX_API_REQUESTS'] ??
      process.env['WIKIPATH_MODULE4_MAX_API_REQUESTS'] ??
      8,
  );
  if (
    !Number.isSafeInteger(apiRequestCap) ||
    apiRequestCap < 1 ||
    apiRequestCap > VALIDATED_WIKIMEDIA_LIMITS.maxRequests
  ) {
    throw new Error(
      `WIKIPATH_MODULE4_MAX_API_REQUESTS must be between 1 and ${VALIDATED_WIKIMEDIA_LIMITS.maxRequests}`,
    );
  }
  const requestedSources = commaSeparated(
    process.env['WIKIPATH_MODULE5_SOURCE_MODES'] ??
      process.env['WIKIPATH_MODULE4_SOURCE_MODES'],
  ) as SourceMode[];
  const supportedSources: SourceMode[] = ['kiwix-only'];
  if (liveConfiguration.liveEnabled) supportedSources.push('hybrid');
  const sources = requestedSources.length
    ? requestedSources.filter((source) => supportedSources.includes(source))
    : supportedSources;
  if (
    sources.length === 0 ||
    (sources.length !== requestedSources.length && requestedSources.length > 0)
  ) {
    throw new Error(
      'WIKIPATH_MODULE4_SOURCE_MODES contains an unavailable or unsupported source',
    );
  }
  const requestedPairIds = commaSeparated(
    process.env['WIKIPATH_MODULE5_PAIRS'] ??
      process.env['WIKIPATH_MODULE4_PAIRS'],
  );
  const availablePairs = process.env['WIKIPATH_MODULE5_PAIRS']
    ? [...PAIRS, ...MODULE5_PAIRS]
    : [...PAIRS];
  const pairs = requestedPairIds.length
    ? availablePairs.filter((pair) => requestedPairIds.includes(pair.id))
    : availablePairs;
  if (requestedPairIds.length > 0 && pairs.length !== requestedPairIds.length) {
    throw new Error('WIKIPATH_MODULE4_PAIRS contains an unsupported pair ID');
  }
  const requestedBudgets = commaSeparated(
    process.env['WIKIPATH_MODULE5_BUDGETS'] ??
      process.env['WIKIPATH_MODULE4_BUDGETS'],
  ).map(Number);
  const budgets = requestedBudgets.length
    ? requestedBudgets
    : [100, 500, 1_000];
  if (budgets.some((budget) => ![100, 500, 1_000].includes(budget))) {
    throw new Error('WIKIPATH_MODULE4_BUDGETS accepts 100, 500 and 1000');
  }
  const requestedStages = commaSeparated(
    process.env['WIKIPATH_MODULE5_CACHE_STAGES'] ??
      process.env['WIKIPATH_MODULE4_CACHE_STAGES'],
  ) as CacheStage[];
  const requestedTraversalModes = commaSeparated(
    process.env['WIKIPATH_MODULE5_TRAVERSAL_MODES'],
  ) as TraversalMode[];
  const supportedTraversalModes: TraversalMode[] = ['strict', 'guided'];
  const traversalModes = requestedTraversalModes.length
    ? requestedTraversalModes.filter((mode) =>
        supportedTraversalModes.includes(mode),
      )
    : supportedTraversalModes;
  if (
    traversalModes.length !== requestedTraversalModes.length &&
    requestedTraversalModes.length > 0
  ) {
    throw new Error(
      'WIKIPATH_MODULE5_TRAVERSAL_MODES accepts strict and guided',
    );
  }
  const root = mkdtempSync(join(tmpdir(), 'wikipath-module4-benchmark-'));
  const rows: Record<string, unknown>[] = [];
  let priorHybridScenario = false;
  let scenarioCount = 0;
  try {
    for (const sourceMode of sources) {
      for (const pair of pairs) {
        for (const budget of budgets) {
          for (const traversalMode of traversalModes) {
            const defaultStages: CacheStage[] = [
              'cold',
              'sqlite-warm',
              'memory-warm',
            ];
            const stages = requestedStages.length
              ? requestedStages.filter((stage) => defaultStages.includes(stage))
              : defaultStages;
            for (const stage of stages) {
              const databasePath = join(
                root,
                `${sourceMode}-${traversalMode}-${pair.id}-${budget}.sqlite`,
              );
              const scenario: Scenario = {
                sourceMode,
                traversalMode,
                pairId: pair.id,
                budget,
                stage,
                databasePath,
                apiRequestCap,
              };
              if (sourceMode === 'hybrid' && priorHybridScenario) {
                await wait(liveConfiguration.limits.minRequestIntervalMs);
              }
              const row = runIsolated(scenario);
              rows.push(row);
              priorHybridScenario = sourceMode === 'hybrid';
              scenarioCount += 1;
              if (scenarioCount % 10 === 0) {
                process.stderr.write(
                  `Completed ${scenarioCount} isolated benchmark scenarios\n`,
                );
              }
            }
          }
        }
      }
    }
    process.stdout.write(
      `${JSON.stringify(
        {
          benchmark: process.env['WIKIPATH_MODULE5_PAIRS']
            ? 'Module 5 real-world Strict DFS versus Guided DFS'
            : 'Module 4 Strict DFS versus Guided DFS',
          dataset: configuration.bookName,
          snapshotVersion: configuration.snapshotVersion,
          hybridIncluded: sources.includes('hybrid'),
          hybridApiRequestCapPerScenario: apiRequestCap,
          rateLimitIntervalMs: liveConfiguration.limits.minRequestIntervalMs,
          isolatedScenarioProcesses: true,
          totalExecutionMs: performance.now() - startedAt,
          rows,
        },
        null,
        2,
      )}\n`,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv[2] === '--worker') {
  runWorker(workerScenario())
    .then((row) => process.stdout.write(`${JSON.stringify(row)}\n`))
    .catch((error: unknown) => {
      process.stderr.write(
        `${error instanceof Error ? error.stack : String(error)}\n`,
      );
      process.exitCode = 1;
    });
} else {
  main().catch((error: unknown) => {
    process.stderr.write(
      `${error instanceof Error ? error.stack : String(error)}\n`,
    );
    process.exitCode = 1;
  });
}
