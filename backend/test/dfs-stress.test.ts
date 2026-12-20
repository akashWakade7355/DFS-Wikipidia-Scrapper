import { describe, expect, it } from 'vitest';
import {
  SearchInputSchema,
  type ArticleIdentity,
  type LinkOption,
} from '@wikipath/shared';
import { runDepthFirstSearch } from '../src/algorithms/dfs.js';
import type { GraphProvider } from '../src/providers/graph-provider.js';
import {
  FixtureProvider,
  type FixtureArticle,
} from '../src/providers/fixture-provider.js';
import { SearchManager } from '../src/services/search-manager.js';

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

function option(
  sourceId: string,
  index: number,
  targetId: string,
  title: string,
): LinkOption {
  return {
    optionId: `${sourceId}:${index}`,
    sourceId,
    orderIndex: index,
    originalHref: `/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`,
    safeClickUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`,
    observedLabel: `link to ${title}`,
    context: null,
    targetReference: title,
    targetPageId: targetId,
    redirectChain: [],
    status: 'pending',
  };
}

function chainProvider(count: number): GraphProvider {
  return {
    kind: 'fixture',
    async resolveArticle(reference) {
      let title = reference;
      try {
        title = new URL(reference).pathname.slice('/wiki/'.length);
      } catch {
        // DFS resolves the observed link's title reference after the first hop.
      }
      title = decodeURIComponent(title).replaceAll('_', ' ');
      const targetIndex = Number(title.slice('Page '.length));
      const index = title === 'Page 0' ? 0 : targetIndex;
      if (!Number.isInteger(index) || index < 0 || index >= count) {
        throw new Error(`Unexpected stress article reference: ${reference}`);
      }
      return {
        value: identity(`p${index}`, `Page ${index}`),
        networkRequests: 0,
        cacheHits: 0,
      };
    },
    async getOutgoingOptions(article) {
      const index = Number(article.pageId.slice(1));
      const options =
        index + 1 < count
          ? [option(article.pageId, 0, `p${index + 1}`, `Page ${index + 1}`)]
          : [];
      return {
        value: {
          providerKind: 'fixture',
          options,
          extractionState: 'complete',
          outgoingOptionCount: options.length,
          revisionId: null,
          retrievedAt: null,
        },
        networkRequests: 0,
        cacheHits: 0,
      };
    },
  };
}

function budgetInput(source: string, destination: string, maxArticles: number) {
  return SearchInputSchema.parse({
    sourceUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(source.replaceAll(' ', '_'))}`,
    targetUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(destination.replaceAll(' ', '_'))}`,
    maxArticles,
  });
}

describe('final bounded stress acceptance', () => {
  it('finds the exact target through a deterministic 100,000-article chain', async () => {
    const count = 100_000;
    const start = performance.now();
    const rssBefore = process.memoryUsage().rss;
    const result = await runDepthFirstSearch(
      chainProvider(count),
      budgetInput('Page 0', `Page ${count - 1}`, count),
      { yieldEvery: 1_000 },
    );
    const elapsedMs = performance.now() - start;
    const rssDeltaMiB = (process.memoryUsage().rss - rssBefore) / 1_048_576;
    console.info(
      `100k DFS fixture: ${elapsedMs.toFixed(0)} ms; RSS delta ${rssDeltaMiB.toFixed(1)} MiB; ${result.metrics.uniqueVisits} visits; ${result.events.length} events`,
    );

    expect(result.status).toBe('found');
    expect(result.metrics.uniqueVisits).toBe(count);
    expect(result.metrics.maximumDepth).toBe(count - 1);
    expect(result.path?.pathClickCount).toBe(count - 1);
    expect(result.path?.steps).toHaveLength(count - 1);
    expect(result.visitSequence[0]).toBe('p0');
    expect(result.visitSequence.at(-1)).toBe(`p${count - 1}`);
    expect(result.path?.steps[0]).toMatchObject({
      observedLabel: 'link to Page 1',
      originalHref: '/wiki/Page_1',
      next: { pageId: 'p1', title: 'Page 1' },
    });
    expect(result.path?.steps.at(-1)?.next.pageId).toBe(`p${count - 1}`);
  }, 120_000);

  it('cancels a long fixture after partial visits without returning a path', async () => {
    const count = 1_000;
    const controller = new AbortController();
    const result = await runDepthFirstSearch(
      chainProvider(count),
      budgetInput('Page 0', `Page ${count - 1}`, count),
      {
        signal: controller.signal,
        yieldEvery: 1,
        onEvent(event) {
          if (event.kind === 'node_entered' && event.depth === 250) {
            controller.abort();
          }
        },
      },
    );

    expect(result.status).toBe('cancelled');
    expect(result.metrics.uniqueVisits).toBe(251);
    expect(result.path).toBeNull();
    expect(result.events.at(-1)).toMatchObject({
      kind: 'run_finished',
      status: 'cancelled',
    });
  });

  it('pages a broad 10,000-option node under the run-store memory ceiling', async () => {
    const optionCount = 10_000;
    const source = identity('source', 'Source');
    const options = Array.from({ length: optionCount }, (_unused, index) =>
      option('source', index, `branch-${index}`, `Branch ${index}`),
    );
    const articles: FixtureArticle[] = [
      { identity: source, options },
      { identity: identity('target', 'Destination'), options: [] },
    ];
    const manager = new SearchManager({
      createFixtureProvider: () => new FixtureProvider(articles),
    });
    const handle = manager.start(
      budgetInput('Source', 'Destination', 1),
      'stress-session',
    );
    const result = await handle.completion;
    const sourceNode = result.nodes.find((node) => node.nodeId === 'source');
    const firstPage = manager.store.page<LinkOption>(
      handle.job.jobId,
      'stress-session',
      'options',
      { nodeId: 'source', limit: 200 },
    );
    console.info(
      `Broad options fixture: ${optionCount} options; ${firstPage.items.length} paged; ${manager.store.bytesUsed} bytes stored`,
    );

    expect(result.status).toBe('limit_reached');
    expect(sourceNode?.outgoingOptionCount).toBe(optionCount);
    expect(sourceNode?.childCount).toBe(0);
    expect(result.metrics.optionsExtracted).toBe(optionCount);
    expect(result.metrics.uniqueVisits).toBe(1);
    expect(firstPage.items).toHaveLength(200);
    expect(firstPage.totalCount).toBe(optionCount);
    expect(firstPage.nextCursor).not.toBeNull();
    expect(manager.store.bytesUsed).toBeLessThan(8_000_000);
  });
});
