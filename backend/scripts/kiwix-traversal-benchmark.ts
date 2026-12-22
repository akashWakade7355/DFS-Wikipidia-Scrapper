import { performance } from 'node:perf_hooks';
import { SearchInputSchema } from '@wikipath/shared';
import { runDepthFirstSearch } from '../src/algorithms/dfs.js';
import { KiwixGraphProvider } from '../src/providers/kiwix-graph-provider.js';
import { KiwixPrototypeProvider } from '../src/providers/kiwix-prototype-provider.js';
import { MediaWikiProvider } from '../src/providers/mediawiki-provider.js';
import { resolveKiwixConfiguration } from '../src/services/wikipedia-config.js';
import { WikipediaRequestScheduler } from '../src/services/wikipedia-request-scheduler.js';

const SOURCE = process.env['WIKIPATH_BENCHMARK_SOURCE'] ?? 'Ada Lovelace';
const TARGET = process.env['WIKIPATH_BENCHMARK_TARGET'] ?? 'Computer';
const BASE_BUDGET = {
  requestTimeoutMs: 15_000,
  minRequestIntervalMs: 1_000,
  maxRunDurationMs: 180_000,
  maxResponseBytes: 5_000_000,
};
const articleUrl = (title: string) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;

async function main(): Promise<void> {
  const configuration = resolveKiwixConfiguration();
  if (!configuration.enabled || !configuration.available) {
    throw new Error(
      'The existing Kiwix dataset must be enabled for this benchmark',
    );
  }
  const results = [];
  for (const maxArticles of [100, 500, 1_000]) {
    const scheduler = new WikipediaRequestScheduler({
      liveEnabled: false,
      userAgent: '',
      limits: { ...BASE_BUDGET, maxRequests: 1 },
      fetcher: async () => {
        throw new Error(
          'The Kiwix-only benchmark attempted an external request',
        );
      },
    });
    const provider = new KiwixGraphProvider({
      local: new KiwixPrototypeProvider({
        baseUrl: configuration.baseUrl,
        bookName: configuration.bookName,
      }),
      baseUrl: configuration.baseUrl,
      bookName: configuration.bookName,
      snapshotVersion: configuration.snapshotVersion!,
      live: new MediaWikiProvider({ scheduler }),
      liveEnabled: false,
    });
    const startedAt = performance.now();
    const result = await runDepthFirstSearch(
      provider,
      SearchInputSchema.parse({
        sourceUrl: articleUrl(SOURCE),
        targetUrl: articleUrl(TARGET),
        maxArticles,
      }),
      { maxDurationMs: BASE_BUDGET.maxRunDurationMs },
    );
    const run = {
      maxArticles,
      status: result.status,
      destinationReached: result.status === 'found',
      visitCount: result.metrics.uniqueVisits,
      optionsExtracted: result.metrics.optionsExtracted,
      optionsExamined: result.metrics.linksExamined,
      normalBacktracks: result.metrics.normalBacktracks,
      failedBranchReturns: result.metrics.failedBranchReturns,
      retrievalFailures: result.metrics.retrievalFailures,
      wikipediaApiRequests: result.metrics.networkRequests,
      kiwixRequests: result.profile.kiwixRequests,
      cacheHits: result.metrics.cacheHits,
      elapsedMs: performance.now() - startedAt,
      pathClickCount: result.path?.pathClickCount ?? null,
      pathSteps:
        result.path?.steps.map((step) => ({
          position: step.position,
          from: step.from.title,
          observedLabel: step.observedLabel,
          originalHref: step.originalHref,
          next: step.next.title,
        })) ?? null,
    };
    results.push(run);
    process.stdout.write(`${JSON.stringify({ progress: run })}\n`);
  }
  process.stdout.write(
    JSON.stringify(
      {
        benchmark: 'Kiwix-only bounded DFS',
        source: SOURCE,
        target: TARGET,
        snapshotVersion: configuration.snapshotVersion,
        externalRequestsAllowed: false,
        runs: results,
      },
      null,
      2,
    ) + '\n',
  );
}

void main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : 'Traversal benchmark failed'}\n`,
  );
  process.exitCode = 1;
});
