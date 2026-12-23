import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ARTICLE_BUDGET,
  MAX_ARTICLE_BUDGET,
  NavigationPathSchema,
  PROVISIONAL_LIVE_SETTINGS,
  SearchInputSchema,
  StartSearchRequestSchema,
  TraversalEventSchema,
} from '../src/index.js';

describe('shared runtime contracts', () => {
  it('requires both inputs and defaults the article budget', () => {
    expect(
      SearchInputSchema.safeParse({
        sourceUrl: 'https://en.wikipedia.org/wiki/A',
      }).success,
    ).toBe(false);
    expect(
      SearchInputSchema.parse({
        sourceUrl: 'https://en.wikipedia.org/wiki/A',
        targetUrl: 'https://en.wikipedia.org/wiki/B',
      }),
    ).toEqual({
      sourceUrl: 'https://en.wikipedia.org/wiki/A',
      targetUrl: 'https://en.wikipedia.org/wiki/B',
      maxArticles: DEFAULT_ARTICLE_BUDGET,
    });
  });

  it('accepts only integer budgets within the approved ceiling', () => {
    const input = {
      sourceUrl: 'https://en.wikipedia.org/wiki/A',
      targetUrl: 'https://en.wikipedia.org/wiki/B',
    };

    expect(
      SearchInputSchema.safeParse({ ...input, maxArticles: 0 }).success,
    ).toBe(false);
    expect(
      SearchInputSchema.safeParse({ ...input, maxArticles: 2.5 }).success,
    ).toBe(false);
    expect(
      SearchInputSchema.safeParse({
        ...input,
        maxArticles: MAX_ARTICLE_BUDGET + 1,
      }).success,
    ).toBe(false);
    expect(
      SearchInputSchema.parse({ ...input, maxArticles: MAX_ARTICLE_BUDGET })
        .maxArticles,
    ).toBe(MAX_ARTICLE_BUDGET);
  });

  it('defaults searches to Live Wikipedia and rejects fixture mode', () => {
    const input = {
      sourceUrl: 'https://en.wikipedia.org/wiki/A',
      targetUrl: 'https://en.wikipedia.org/wiki/B',
    };

    expect(StartSearchRequestSchema.parse(input)).toMatchObject({
      provider: 'live',
      maxArticles: DEFAULT_ARTICLE_BUDGET,
    });
    expect(
      StartSearchRequestSchema.safeParse({ ...input, provider: 'fixture' })
        .success,
    ).toBe(false);
  });

  it('rejects obsolete traversal-mode fields instead of silently accepting them', () => {
    const input = {
      sourceUrl: 'https://en.wikipedia.org/wiki/A',
      targetUrl: 'https://en.wikipedia.org/wiki/B',
    };

    expect(
      SearchInputSchema.safeParse({ ...input, traversalMode: 'strict' })
        .success,
    ).toBe(false);
    expect(
      SearchInputSchema.safeParse({ ...input, traversalMode: 'guided' })
        .success,
    ).toBe(false);
    expect(
      StartSearchRequestSchema.safeParse({ ...input, traversalMode: 'strict' })
        .success,
    ).toBe(false);
  });

  it('rejects unsupported URL shapes at the shared boundary', () => {
    expect(
      SearchInputSchema.safeParse({
        sourceUrl: 'https://wikipedia.org/wiki/Film',
        targetUrl: 'https://en.wikipedia.org/wiki/Marvel_Comics',
      }).success,
    ).toBe(false);
    expect(
      SearchInputSchema.safeParse({
        sourceUrl: 'https://en.wikipedia.org/wiki/Film?oldid=123',
        targetUrl: 'https://en.wikipedia.org/wiki/Marvel_Comics',
      }).success,
    ).toBe(false);
  });

  it('keeps provisional live settings disabled and explicitly unvalidated', () => {
    expect(PROVISIONAL_LIVE_SETTINGS.liveEnabled).toBe(false);
    expect(PROVISIONAL_LIVE_SETTINGS.settingsStatus).toBe(
      'provisional_unvalidated',
    );
  });

  it('validates discriminated event payloads and preserves nullable counts', () => {
    const base = {
      jobId: 'job-1',
      sequence: 1,
      observedAt: '2026-12-19T00:00:00.000Z',
      metrics: {
        uniqueVisits: 1,
        linksExamined: 0,
        optionsExtracted: 0,
        normalBacktracks: 0,
        failedBranchReturns: 0,
        retrievalFailures: 0,
        networkRequests: 0,
        cacheHits: 0,
        currentDepth: 0,
        maximumDepth: 0,
        elapsedMs: 0,
      },
    };

    expect(
      TraversalEventSchema.parse({
        ...base,
        kind: 'options_extracted',
        nodeId: '1',
        optionCount: null,
        extractionState: 'uninspected',
      }).kind,
    ).toBe('options_extracted');
    expect(
      TraversalEventSchema.safeParse({
        ...base,
        kind: 'link_considered',
        nodeId: '1',
        optionId: '1:0',
        orderIndex: -1,
      }).success,
    ).toBe(false);
  });

  it('rejects a navigation path whose click count differs from its evidence', () => {
    const identity = {
      pageId: '1',
      title: 'A',
      canonicalUrl: 'https://en.wikipedia.org/wiki/A',
      namespace: 0,
      requestedReference: 'A',
      redirectChain: [],
    };

    expect(
      NavigationPathSchema.safeParse({
        status: 'found',
        source: identity,
        target: { ...identity, pageId: '2', title: 'B' },
        steps: [],
        pathClickCount: 1,
        providerKind: 'fixture',
      }).success,
    ).toBe(false);
  });
});
