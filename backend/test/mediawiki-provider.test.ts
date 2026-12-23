import { describe, expect, it, vi } from 'vitest';
import { SearchInputSchema, type OperationalLimits } from '@wikipath/shared';
import { runDepthFirstSearch } from '../src/algorithms/dfs.js';
import { MediaWikiProvider } from '../src/providers/mediawiki-provider.js';
import type { GraphProvider } from '../src/providers/graph-provider.js';
import { WikipediaRequestScheduler } from '../src/services/wikipedia-request-scheduler.js';
import { WIKIPEDIA_API_ENDPOINT } from '../src/services/article-resolver.js';

const limits: OperationalLimits = {
  maxRequests: 30,
  requestTimeoutMs: 1_000,
  minRequestIntervalMs: 0,
  maxRunDurationMs: 10_000,
  maxResponseBytes: 100_000,
};
const userAgent = 'WikiPathBot/0.1 (mailto:wikipath@example.org)';
const articleUrl = (title: string) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;

function responseFor(urlValue: URL): Response {
  const action = urlValue.searchParams.get('action');
  if (action === 'query') {
    const requestedTitles = (urlValue.searchParams.get('titles') ?? '').split(
      '|',
    );
    const aliases: Record<string, [number, string]> = {
      Source: [1, 'Source'],
      Branch: [2, 'Branch'],
      'Destination alias': [3, 'Destination'],
      Destination: [3, 'Destination'],
    };
    const redirects = requestedTitles
      .filter((title) => title === 'Destination alias')
      .map((title) => ({ from: title, to: 'Destination' }));
    return Response.json({
      query: {
        ...(redirects.length > 0 ? { redirects } : {}),
        pages: requestedTitles.map((requestedTitle) => {
          const [pageid, title] = aliases[requestedTitle] ?? [
            99,
            requestedTitle,
          ];
          return { pageid, ns: 0, title };
        }),
      },
    });
  }

  const pageId = urlValue.searchParams.get('pageid');
  const article = {
    '1': {
      title: 'Source',
      revid: 11,
      text: `<div class="mw-parser-output"><h2>First section</h2><a href="/wiki/Branch">Actual branch label</a></div>`,
    },
    '2': {
      title: 'Branch',
      revid: 22,
      text: `<div class="mw-parser-output"><a href="/wiki/Destination_alias#Summary">Reached link</a></div>`,
    },
    '3': { title: 'Destination', revid: 33, text: '<p>no content wrapper</p>' },
  }[pageId ?? ''];
  return Response.json({
    parse: article ? { pageid: Number(pageId), ...article } : undefined,
  });
}

function makeScheduler(
  fetcher: typeof fetch,
  maxRequests = limits.maxRequests,
) {
  return new WikipediaRequestScheduler({
    liveEnabled: true,
    userAgent,
    limits: { ...limits, maxRequests },
    fetcher,
    wait: vi.fn(async () => {}),
  });
}

describe('MediaWikiProvider', () => {
  it('drives existing DFS from canonical MediaWiki data and keeps exact hyperlink evidence', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) =>
      responseFor(new URL(String(input))),
    );
    const provider = new MediaWikiProvider({
      runId: 'provider-test',
      scheduler: makeScheduler(fetcher),
      now: () => new Date('2026-12-19T10:00:00.000Z'),
    });
    const result = await runDepthFirstSearch(
      provider,
      SearchInputSchema.parse({
        sourceUrl: articleUrl('Source'),
        targetUrl: articleUrl('Destination_alias'),
        maxArticles: 3,
      }),
    );

    expect(result.status).toBe('found');
    expect(result.visitSequence).toEqual(['1', '2', '3']);
    expect(result.path?.pathClickCount).toBe(2);
    expect(result.path?.steps[0]).toMatchObject({
      observedLabel: 'Actual branch label',
      originalHref: '/wiki/Branch',
      context: 'First section',
    });
    expect(result.path?.steps[1]).toMatchObject({
      observedLabel: 'Reached link',
      originalHref: '/wiki/Destination_alias#Summary',
      redirectChain: ['Destination alias', 'Destination'],
    });
    expect(result.metrics.networkRequests).toBe(fetcher.mock.calls.length);
    expect(result.profile.resolutionMs).toBeGreaterThanOrEqual(0);
    expect(
      fetcher.mock.calls.every((call) =>
        String(call[0]).startsWith(WIKIPEDIA_API_ENDPOINT),
      ),
    ).toBe(true);
  });

  it('returns cached provenance and partial extraction without claiming zero links', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) =>
      responseFor(new URL(String(input))),
    );
    const provider = new MediaWikiProvider({
      runId: 'cache-test',
      scheduler: makeScheduler(fetcher),
      now: () => new Date('2026-12-19T10:00:00.000Z'),
    });
    const identity = (await provider.resolveArticle(articleUrl('Destination')))
      .value;
    const first = await provider.getOutgoingOptions(identity);
    const second = await provider.getOutgoingOptions(identity);
    expect(first.value).toMatchObject({
      extractionState: 'partial',
      outgoingOptionCount: null,
      revisionId: '33',
      providerKind: 'live',
    });
    expect(second.value.providerKind).toBe('cached');
    expect(second.networkRequests).toBe(0);
    expect(second.cacheHits).toBe(1);
    expect(second.profile?.extractedLinksCacheHits).toBe(1);
  });

  it('batch-resolves observed candidates while Guided DFS keeps stable equal-score order', async () => {
    const optionTitles = Array.from(
      { length: 50 },
      (_, index) => `Leaf ${index + 1}`,
    );
    const fetcherFactory = () =>
      vi.fn<typeof fetch>(async (input) => {
        const url = new URL(String(input));
        if (url.searchParams.get('action') === 'query') {
          const titles = (url.searchParams.get('titles') ?? '').split('|');
          return Response.json({
            query: {
              pages: titles.map((title) => {
                if (title === 'Source')
                  return { pageid: 1, ns: 0, title: 'Source' };
                if (title === 'Target')
                  return { pageid: 999, ns: 0, title: 'Target' };
                const index = Number(title.slice('Leaf '.length));
                return { pageid: index + 1, ns: 0, title };
              }),
            },
          });
        }
        const pageId = Number(url.searchParams.get('pageid'));
        if (pageId === 1) {
          const anchors = optionTitles
            .map(
              (title) =>
                `<a href="/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}">${title}</a>`,
            )
            .join('');
          return Response.json({
            parse: {
              pageid: 1,
              title: 'Source',
              text: `<div class="mw-parser-output">${anchors}</div>`,
            },
          });
        }
        return Response.json({
          parse: {
            pageid: pageId,
            title: pageId === 999 ? 'Target' : `Leaf ${pageId - 1}`,
            text: '<div class="mw-parser-output"></div>',
          },
        });
      });
    const input = SearchInputSchema.parse({
      sourceUrl: articleUrl('Source'),
      targetUrl: articleUrl('Target'),
      maxArticles: 51,
    });
    const createPacedRun = async (runId: string, batched: boolean) => {
      const fetcher = fetcherFactory();
      let now = 1_000;
      const scheduler = new WikipediaRequestScheduler({
        liveEnabled: true,
        userAgent,
        limits: {
          ...limits,
          maxRequests: 150,
          maxRunDurationMs: 200_000,
          minRequestIntervalMs: 1_000,
        },
        fetcher,
        now: () => now,
        wait: vi.fn(async (milliseconds: number) => {
          now += milliseconds;
        }),
      });
      const mediaWikiProvider = new MediaWikiProvider({
        runId,
        scheduler,
      });
      const provider: GraphProvider = batched
        ? mediaWikiProvider
        : {
            kind: 'live',
            resolveArticle: (reference, signal) =>
              mediaWikiProvider.resolveArticle(reference, signal),
            getOutgoingOptions: (article, signal) =>
              mediaWikiProvider.getOutgoingOptions(article, signal),
          };
      return {
        fetcher,
        result: await runDepthFirstSearch(provider, input),
      };
    };
    const optimized = await createPacedRun('batch-order-test', true);
    const baseline = await createPacedRun('single-title-baseline', false);

    expect(optimized.result.status).toBe('search_exhausted');
    expect(baseline.result.status).toBe('search_exhausted');
    expect(optimized.result.visitSequence).toEqual([
      '1',
      ...Array.from({ length: 50 }, (_, index) => String(index + 2)),
    ]);
    expect(baseline.result.visitSequence).toEqual(
      optimized.result.visitSequence,
    );
    const queryCalls = optimized.fetcher.mock.calls.filter((call) =>
      String(call[0]).includes('action=query'),
    );
    expect(queryCalls).toHaveLength(2);
    expect(optimized.result.metrics.linksExamined).toBe(50);
    expect(optimized.result.metrics.uniqueVisits).toBe(51);
    expect(optimized.result.metrics.networkRequests).toBeLessThan(
      baseline.result.metrics.networkRequests,
    );
    expect(baseline.result.profile.schedulerWaitMs).toBeGreaterThan(
      optimized.result.profile.schedulerWaitMs,
    );
    console.info(
      `controlled 50-sibling profile: single-title=${baseline.result.metrics.networkRequests} requests/${Math.round(baseline.result.profile.schedulerWaitMs)} ms scheduler wait; batched=${optimized.result.metrics.networkRequests} requests/${Math.round(optimized.result.profile.schedulerWaitMs)} ms; Guided DFS visited the same ${optimized.result.metrics.uniqueVisits} articles in stable relevance order`,
    );
  });

  it('reuses bounded identity and extracted-link caches across provider instances', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) =>
      responseFor(new URL(String(input))),
    );
    const scheduler = makeScheduler(fetcher);
    const firstProvider = new MediaWikiProvider({
      runId: 'semantic-cache-first',
      scheduler,
    });
    const identity = (await firstProvider.resolveArticle(articleUrl('Source')))
      .value;
    await firstProvider.getOutgoingOptions(identity);
    const countAfterFetch = fetcher.mock.calls.length;

    const secondProvider = new MediaWikiProvider({
      runId: 'semantic-cache-second',
      scheduler,
    });
    const identityHit = await secondProvider.resolveArticle(
      articleUrl('Source'),
    );
    const linksHit = await secondProvider.getOutgoingOptions(identityHit.value);

    expect(fetcher).toHaveBeenCalledTimes(countAfterFetch);
    expect(identityHit.cacheHits).toBe(1);
    expect(identityHit.profile?.identityCacheHits).toBe(1);
    expect(linksHit.cacheHits).toBe(1);
    expect(linksHit.profile?.extractedLinksCacheHits).toBe(1);
  });
});
