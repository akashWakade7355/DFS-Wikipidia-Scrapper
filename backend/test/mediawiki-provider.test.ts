import { describe, expect, it, vi } from 'vitest';
import { SearchInputSchema, type OperationalLimits } from '@wikipath/shared';
import { runDepthFirstSearch } from '../src/algorithms/dfs.js';
import { MediaWikiProvider } from '../src/providers/mediawiki-provider.js';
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
    const requestedTitle = urlValue.searchParams.get('titles') ?? '';
    const aliases: Record<string, [number, string]> = {
      Source: [1, 'Source'],
      Branch: [2, 'Branch'],
      'Destination alias': [3, 'Destination'],
      Destination: [3, 'Destination'],
    };
    const [pageid, title] = aliases[requestedTitle] ?? [99, requestedTitle];
    return Response.json({
      query: {
        ...(requestedTitle === 'Destination alias'
          ? { redirects: [{ from: requestedTitle, to: 'Destination' }] }
          : {}),
        pages: [{ pageid, ns: 0, title }],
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

function makeScheduler(fetcher: typeof fetch) {
  return new WikipediaRequestScheduler({
    liveEnabled: true,
    userAgent,
    limits,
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
  });
});
