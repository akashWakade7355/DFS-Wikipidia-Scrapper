import { describe, expect, it, vi } from 'vitest';
import {
  ArticleResolver,
  parseEnglishWikipediaArticleUrl,
  WIKIPEDIA_API_ENDPOINT,
} from '../src/services/article-resolver.js';
import { GraphProviderError } from '../src/providers/graph-provider.js';

function apiResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function pagePayload(
  page: Record<string, unknown>,
  query: Record<string, unknown> = {},
) {
  return { query: { pages: [page], ...query } };
}

describe('English Wikipedia article URL validation', () => {
  it('normalizes underscores and ignores fragments and tracking parameters', () => {
    expect(
      parseEnglishWikipediaArticleUrl(
        'https://en.wikipedia.org/wiki/Film_history?utm_source=class#Overview',
      ),
    ).toEqual({
      originalUrl:
        'https://en.wikipedia.org/wiki/Film_history?utm_source=class#Overview',
      requestedTitle: 'Film history',
    });
  });

  it.each([
    'http://en.wikipedia.org/wiki/Film',
    'https://wikipedia.org/wiki/Film',
    'https://en.wikipedia.org.evil.example/wiki/Film',
    'https://user:pass@en.wikipedia.org/wiki/Film',
    'https://en.wikipedia.org:8443/wiki/Film',
    'https://en.wikipedia.org/w/index.php?title=Film',
    'https://en.wikipedia.org/wiki/Film?oldid=123',
    'https://en.wikipedia.org/wiki/%E0%A4%A',
    'https://en.wikipedia.org/wiki/',
  ])('rejects unsupported article URL %s', (url) => {
    expect(() => parseEnglishWikipediaArticleUrl(url)).toThrow(
      GraphProviderError,
    );
  });
});

describe('ArticleResolver', () => {
  it('uses only the fixed API endpoint and resolves a redirect chain to page ID', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      apiResponse(
        pagePayload(
          { pageid: 101, ns: 0, title: 'Film' },
          {
            normalized: [{ from: 'film history', to: 'Film history' }],
            redirects: [{ from: 'Film history', to: 'Film' }],
          },
        ),
      ),
    );
    const resolver = new ArticleResolver(fetcher);

    const identity = await resolver.resolve(
      'https://en.wikipedia.org/wiki/film_history#History',
    );

    expect(identity).toMatchObject({
      pageId: '101',
      title: 'Film',
      namespace: 0,
      redirectChain: ['film history', 'Film history', 'Film'],
    });
    expect(identity.canonicalUrl).toBe('https://en.wikipedia.org/wiki/Film');
    const requestedUrl = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(requestedUrl.origin + requestedUrl.pathname).toBe(
      WIKIPEDIA_API_ENDPOINT,
    );
    expect(requestedUrl.searchParams.get('action')).toBe('query');
    expect(requestedUrl.searchParams.get('titles')).toBe('film history');
    expect(requestedUrl.searchParams.get('redirects')).toBe('1');
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      method: 'GET',
      redirect: 'error',
    });
  });

  it('allows colon-containing main-namespace article titles', async () => {
    const resolver = new ArticleResolver(
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          apiResponse(pagePayload({ pageid: 202, ns: 0, title: 'Foo: Bar' })),
        ),
    );

    await expect(
      resolver.resolve('https://en.wikipedia.org/wiki/Foo%3A_Bar'),
    ).resolves.toMatchObject({ pageId: '202', title: 'Foo: Bar' });
  });

  it('resolves a bounded multi-title request and classifies each missing title', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      apiResponse({
        query: {
          redirects: [{ from: 'Movie', to: 'Film' }],
          pages: [
            { pageid: 12, ns: 0, title: 'Film' },
            { ns: 0, title: 'Absent', missing: true },
          ],
        },
      }),
    );
    const resolver = new ArticleResolver(fetcher);
    const results = await resolver.resolveMany([
      'https://en.wikipedia.org/wiki/Movie',
      'https://en.wikipedia.org/wiki/Absent',
    ]);

    expect(
      new URL(String(fetcher.mock.calls[0]?.[0])).searchParams.get('titles'),
    ).toBe('Movie|Absent');
    expect(results[0]).toMatchObject({
      identity: {
        pageId: '12',
        title: 'Film',
        redirectChain: ['Movie', 'Film'],
      },
    });
    expect(results[1]).toMatchObject({
      error: { code: 'missing_article' },
    });
  });

  it('rejects resolved non-article namespaces and missing pages', async () => {
    const namespaceResolver = new ArticleResolver(
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          apiResponse(
            pagePayload({ pageid: 1, ns: 14, title: 'Category:Films' }),
          ),
        ),
    );
    const missingResolver = new ArticleResolver(
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          apiResponse(pagePayload({ ns: 0, title: 'Absent', missing: true })),
        ),
    );

    await expect(
      namespaceResolver.resolve(
        'https://en.wikipedia.org/wiki/Category%3AFilms',
      ),
    ).rejects.toMatchObject({ code: 'invalid_reference' });
    await expect(
      missingResolver.resolve('https://en.wikipedia.org/wiki/Absent'),
    ).rejects.toMatchObject({ code: 'missing_article' });
  });

  it('classifies network outages, API maxlag and malformed responses truthfully', async () => {
    const networkFailure = new ArticleResolver(
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline')),
    );
    const maxlag = new ArticleResolver(
      vi.fn<typeof fetch>().mockResolvedValue(
        apiResponse({
          error: { code: 'maxlag', info: 'Database replica lagged' },
        }),
      ),
    );
    const malformed = new ArticleResolver(
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(apiResponse({ query: { pages: 'wrong' } })),
    );
    const url = 'https://en.wikipedia.org/wiki/Film';

    await expect(networkFailure.resolve(url)).rejects.toMatchObject({
      code: 'temporary_failure',
      networkRequests: 1,
    });
    await expect(maxlag.resolve(url)).rejects.toMatchObject({
      code: 'temporary_failure',
      message: 'Database replica lagged',
    });
    await expect(malformed.resolve(url)).rejects.toMatchObject({
      code: 'invalid_data',
    });
  });

  it('preserves scheduler request and time limit errors instead of masking them', async () => {
    const resolver = new ArticleResolver(
      vi
        .fn<typeof fetch>()
        .mockRejectedValue(
          new GraphProviderError(
            'resource_limit',
            'The run has reached its configured Wikipedia request limit',
          ),
        ),
    );

    await expect(
      resolver.resolve('https://en.wikipedia.org/wiki/Film'),
    ).rejects.toMatchObject({
      code: 'resource_limit',
      message: 'The run has reached its configured Wikipedia request limit',
    });
  });
});
