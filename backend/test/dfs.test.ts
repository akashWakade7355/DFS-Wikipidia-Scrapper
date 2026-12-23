import { describe, expect, it } from 'vitest';
import {
  SearchInputSchema,
  type ArticleIdentity,
  type LinkOption,
} from '@wikipath/shared';
import { runDepthFirstSearch } from '../src/algorithms/dfs.js';
import {
  FixtureProvider,
  type FixtureArticle,
} from '../src/providers/fixture-provider.js';
import { backtrackingFixture } from '../src/providers/fixtures.js';
import {
  GraphProviderError,
  type GraphProvider,
} from '../src/providers/graph-provider.js';

function page(
  pageId: string,
  title: string,
  outgoing: Array<[string | null, string, string?]> = [],
): FixtureArticle {
  const identity: ArticleIdentity = {
    pageId,
    title,
    canonicalUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`,
    namespace: 0,
    requestedReference: title,
    redirectChain: [],
  };
  const options: LinkOption[] = outgoing.map(
    ([targetId, targetTitle, observedLabel], orderIndex) => ({
      optionId: `${pageId}:${orderIndex}`,
      sourceId: pageId,
      orderIndex,
      originalHref: `/wiki/${encodeURIComponent(targetTitle.replaceAll(' ', '_'))}`,
      safeClickUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(targetTitle.replaceAll(' ', '_'))}`,
      observedLabel: observedLabel ?? `anchor ${targetTitle}`,
      context: null,
      targetReference: targetTitle,
      targetPageId: targetId,
      redirectChain: [],
      status: 'pending',
    }),
  );
  return { identity, options };
}

function searchInput(
  sourceUrl: string,
  targetUrl: string,
  maxArticles = 1_000,
) {
  const articleUrl = (value: string) =>
    value.startsWith('https://')
      ? value
      : `https://en.wikipedia.org/wiki/${encodeURIComponent(value.replaceAll(' ', '_'))}`;
  return SearchInputSchema.parse({
    sourceUrl: articleUrl(sourceUrl),
    targetUrl: articleUrl(targetUrl),
    maxArticles,
  });
}

describe('iterative Guided DFS traversal', () => {
  it('uses original hyperlink order to break equal relevance scores', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source', [
        ['b', 'B'],
        ['c', 'C'],
      ]),
      page('b', 'B', [['d', 'D']]),
      page('d', 'D', [['e', 'E']]),
      page('e', 'E', [['t', 'Target']]),
      page('c', 'C', [['t', 'Target']]),
      page('t', 'Target'),
    ]);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
    );

    expect(result.status).toBe('found');
    expect(result.visitSequence).toEqual(['s', 'b', 'd', 'e', 't']);
    expect(result.path?.pathClickCount).toBe(4);
    expect(result.nodes.some((node) => node.nodeId === 'c')).toBe(false);
  });

  it('prioritizes an exact destination link ahead of an earlier unrelated link', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source', [
        ['b', 'B'],
        ['t', 'Target'],
      ]),
      page('b', 'B', [['t', 'Target']]),
      page('t', 'Target'),
    ]);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
    );

    expect(result.status).toBe('found');
    expect(result.visitSequence).toEqual(['s', 't']);
    expect(result.path?.pathClickCount).toBe(1);
    expect(
      result.optionsByNode['s']?.map((option) => option.orderIndex),
    ).toEqual([0, 1]);
    expect(
      result.optionsByNode['s']?.map((option) => option.relevance?.guidedOrder),
    ).toEqual([2, 1]);
    expect(
      result.events.find((event) => event.kind === 'link_considered'),
    ).toMatchObject({
      nodeId: 's',
      orderIndex: 1,
      guidedOrder: 1,
    });
  });

  it('visits the canonical target on the final allowed article', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source', [['b', 'B']]),
      page('b', 'B', [['t', 'Target']]),
      page('t', 'Target'),
    ]);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target', 3),
    );

    expect(result.status).toBe('found');
    expect(result.metrics.uniqueVisits).toBe(3);
    expect(result.path?.pathClickCount).toBe(2);
  });

  it('handles a source that is already the target without expanding it', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source', [['t', 'Target']]),
      page('t', 'Target'),
    ]);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Source', 1),
    );

    expect(result.status).toBe('found');
    expect(result.visitSequence).toEqual(['s']);
    expect(result.path?.steps).toEqual([]);
    expect(result.metrics.linksExamined).toBe(0);
    expect(result.nodes[0]?.outgoingOptionCount).toBeNull();
  });

  it('skips a directed cycle when it reaches an already visited canonical page', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source', [
        ['a', 'A'],
        ['b', 'B'],
      ]),
      page('a', 'A', [['s', 'Source']]),
      page('b', 'B', [['t', 'Target']]),
      page('t', 'Target'),
    ]);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
    );

    expect(result.status).toBe('found');
    expect(result.visitSequence).toEqual(['s', 'a', 'b', 't']);
    expect(result.optionsByNode['a']?.[0]?.status).toBe('already_visited');
  });
});

describe('Guided DFS ranking and full exploration', () => {
  it('prioritizes a canonical destination candidate without changing original link order', async () => {
    const provider = new FixtureProvider([
      page('source', 'Source', [
        ['branch', 'Unrelated branch'],
        ['target', 'Artificial intelligence'],
      ]),
      page('branch', 'Unrelated branch'),
      page('target', 'Artificial intelligence'),
    ]);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Artificial intelligence', 10),
    );
    const rootOptions = result.optionsByNode['source'] ?? [];
    const rootConsidered = result.events.filter(
      (event) => event.kind === 'link_considered' && event.nodeId === 'source',
    );

    expect(result.status).toBe('found');
    expect(result.visitSequence).toEqual(['source', 'target']);
    expect(result.path?.pathClickCount).toBe(1);
    expect(result.path?.steps[0]).toMatchObject({
      observedLabel: 'anchor Artificial intelligence',
      originalHref: '/wiki/Artificial_intelligence',
      next: { pageId: 'target', title: 'Artificial intelligence' },
    });
    expect(rootOptions.map((option) => option.orderIndex)).toEqual([0, 1]);
    expect(rootOptions.map((option) => option.relevance?.guidedOrder)).toEqual([
      2, 1,
    ]);
    expect(rootOptions[1]?.relevance).toMatchObject({
      score: 1_000,
      canonicalIdentityMatch: true,
    });
    expect(rootConsidered[0]).toMatchObject({
      kind: 'link_considered',
      orderIndex: 1,
      guidedOrder: 1,
    });
    expect(result.profile.relevanceScoringMs).toBeGreaterThanOrEqual(0);
  });

  it('backtracks through misleading high scores, handles cycles and still explores lower ranked links', async () => {
    const provider = new FixtureProvider([
      page('source', 'Source', [
        ['misleading', 'Misleading article', 'Goal concept'],
        ['alternative', 'Alternative', 'another option'],
      ]),
      page('misleading', 'Misleading article', [
        ['source', 'Source'],
        ['dead', 'Dead end'],
      ]),
      page('dead', 'Dead end'),
      page('alternative', 'Alternative', [['target', 'Goal concept']]),
      page('target', 'Goal concept'),
    ]);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Goal concept', 10),
    );
    const rootOptions = result.optionsByNode['source'] ?? [];

    expect(result.status).toBe('found');
    expect(result.visitSequence).toEqual([
      'source',
      'misleading',
      'dead',
      'alternative',
      'target',
    ]);
    expect(result.metrics.normalBacktracks).toBe(2);
    expect(
      result.events.some(
        (event) =>
          event.kind === 'link_skipped' && event.nodeId === 'misleading',
      ),
    ).toBe(true);
    expect(result.path?.steps.map((step) => step.from.pageId)).toEqual([
      'source',
      'alternative',
    ]);
    expect(result.path?.steps[0]).toMatchObject({
      observedLabel: 'another option',
      next: { pageId: 'alternative' },
    });
    expect(rootOptions.map((option) => option.orderIndex)).toEqual([0, 1]);
    expect(rootOptions[0]?.relevance?.score).toBeGreaterThan(
      rootOptions[1]?.relevance?.score ?? 0,
    );
    expect(rootOptions[0]?.relevance?.guidedOrder).toBe(1);
    expect(rootOptions[1]?.relevance?.guidedOrder).toBe(2);
    expect(
      result.nodes.find((node) => node.nodeId === 'source')?.observationSource,
    ).toBe('fixture');
    expect(result.path?.providerKind).toBe('fixture');
  });

  it('reports an unreachable destination after cycle-safe guided exploration', async () => {
    const provider = new FixtureProvider([
      page('source', 'Source', [['loop', 'Loop']]),
      page('loop', 'Loop', [['source', 'Source']]),
      page('target', 'Missing target'),
    ]);
    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Missing target', 10),
    );

    expect(result.status).toBe('search_exhausted');
    expect(result.path).toBeNull();
    expect(result.visitSequence).toEqual(['source', 'loop']);
    expect(result.optionsByNode['loop']?.[0]?.status).toBe('already_visited');
  });
});

describe('DFS terminal outcomes and cancellation', () => {
  it('reports a fully explored disconnected fixture as exhausted', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source', [['a', 'A']]),
      page('a', 'A'),
      page('t', 'Target'),
    ]);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
    );

    expect(result.status).toBe('search_exhausted');
    expect(result.path).toBeNull();
    expect(result.visitSequence).toEqual(['s', 'a']);
    expect(result.metrics.normalBacktracks).toBe(1);
  });

  it('reports the visit budget without claiming global unreachability', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source', [['a', 'A']]),
      page('a', 'A'),
      page('t', 'Target'),
    ]);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target', 1),
    );

    expect(result.status).toBe('limit_reached');
    expect(result.reason).toContain('within 1 article visits');
    expect(result.path).toBeNull();
    expect(result.metrics.uniqueVisits).toBe(1);
    expect(result.optionsByNode['s']?.[0]?.status).toBe('budget_blocked');
  });

  it('returns incomplete when retrieval fails instead of exhausting the branch', async () => {
    const provider = new FixtureProvider(
      [page('s', 'Source', [['a', 'A']]), page('a', 'A'), page('t', 'Target')],
      {
        failures: {
          'page:a': {
            code: 'temporary_failure',
            message: 'temporary fixture failure',
          },
        },
      },
    );

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
    );

    expect(result.status).toBe('incomplete');
    expect(result.nodes.find((node) => node.nodeId === 'a')?.status).toBe(
      'failed',
    );
    expect(result.metrics.retrievalFailures).toBe(1);
    expect(result.metrics.failedBranchReturns).toBe(1);
    expect(result.metrics.normalBacktracks).toBe(0);
    expect(result.path).toBeNull();
  });

  it('returns cancelled without entering the source when already aborted', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source'),
      page('t', 'Target'),
    ]);
    const controller = new AbortController();
    controller.abort();

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
      { signal: controller.signal },
    );

    expect(result.status).toBe('cancelled');
    expect(result.nodes).toEqual([]);
    expect(result.events.at(-1)?.kind).toBe('run_finished');
  });

  it('stops visits when cancellation arrives during provider wait', async () => {
    const delayed = [
      page('s', 'Source', [['a', 'A']]),
      { ...page('a', 'A', [['t', 'Target']]), delayMs: 1_000 },
      page('t', 'Target'),
    ];
    const provider = new FixtureProvider(delayed);
    const controller = new AbortController();
    const pending = runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
      { signal: controller.signal },
    );
    setTimeout(() => controller.abort(), 10);

    const result = await pending;

    expect(result.status).toBe('cancelled');
    expect(result.visitSequence).toEqual(['s', 'a']);
    expect(result.path).toBeNull();
  });

  it('classifies a runtime cap as incomplete and keeps its partial record', async () => {
    const provider = new FixtureProvider(
      [page('s', 'Source'), page('t', 'Target')],
      {
        resolveDelayMs: 50,
      },
    );

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
      { maxDurationMs: 5 },
    );

    expect(result.status).toBe('incomplete');
    expect(result.reason).toContain('time limit');
    expect(result.nodes).toEqual([]);
    expect(result.metrics.normalBacktracks).toBe(0);
    expect(result.metrics.failedBranchReturns).toBe(0);
    expect(result.metrics.maximumDepth).toBe(0);
    expect(result.metrics.currentDepth).toBeNull();
  });

  it('does not count timeout cleanup as DFS returns or current depth', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source', [['a', 'A']]),
      { ...page('a', 'A', [['t', 'Target']]), delayMs: 1_000 },
      page('t', 'Target'),
    ]);
    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
      { maxDurationMs: 20 },
    );

    expect(result.status).toBe('incomplete');
    expect(result.reason).toBe('Search time limit reached after 20 ms');
    expect(result.visitSequence).toEqual(['s', 'a']);
    expect(result.metrics.normalBacktracks).toBe(0);
    expect(result.metrics.failedBranchReturns).toBe(0);
    expect(result.metrics.maximumDepth).toBe(1);
    expect(result.metrics.currentDepth).toBeNull();
    expect(
      result.events.filter((event) => event.kind === 'branch_returned'),
    ).toHaveLength(0);
  });

  it('stops on a request cap with its specific reason and no synthetic backtrack', async () => {
    const fixture = new FixtureProvider([
      page('s', 'Source', [['a', 'A']]),
      page('a', 'A'),
      page('t', 'Target'),
    ]);
    let resolutions = 0;
    const provider: GraphProvider = {
      kind: 'live',
      async resolveArticle(reference, signal) {
        resolutions += 1;
        if (resolutions === 3) {
          throw new GraphProviderError(
            'resource_limit',
            'The run has reached its configured Wikipedia request limit',
          );
        }
        return await fixture.resolveArticle(reference, signal);
      },
      getOutgoingOptions: (article, signal) =>
        fixture.getOutgoingOptions(article, signal),
    };
    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
    );

    expect(result.status).toBe('incomplete');
    expect(result.reason).toContain('Wikipedia request limit');
    expect(result.visitSequence).toEqual(['s']);
    expect(result.metrics.normalBacktracks).toBe(0);
    expect(result.metrics.failedBranchReturns).toBe(0);
    expect(
      result.events.filter((event) => event.kind === 'branch_returned'),
    ).toHaveLength(0);
  });
});

describe('DFS exploration evidence and exact path', () => {
  it('records ordered branch returns without adding them to the directed path', async () => {
    const provider = new FixtureProvider(backtrackingFixture);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Destination'),
    );
    const returns = result.events.filter(
      (event) => event.kind === 'branch_returned',
    );

    expect(result.status).toBe('found');
    expect(
      returns.map((event) =>
        event.kind === 'branch_returned'
          ? [event.fromNodeId, event.toNodeId]
          : [],
      ),
    ).toEqual([
      ['4', '2'],
      ['2', '1'],
    ]);
    expect(result.metrics.normalBacktracks).toBe(2);
    expect(result.path?.steps.map((step) => step.next.title)).toEqual([
      'Second branch',
      'Destination',
    ]);
    expect(
      result.path?.steps.some((step) => step.next.title === 'Dead end'),
    ).toBe(false);
    expect(result.events.map((event) => event.sequence)).toEqual(
      result.events.map((_event, index) => index + 1),
    );
  });

  it('retains five ordered options separately from two first-visit children', async () => {
    const provider = new FixtureProvider(
      [
        page('s', 'Source', [
          ['a', 'A'],
          ['b', 'B'],
          ['a', 'A duplicate'],
          [null, 'Missing page'],
          ['a', 'A alias'],
        ]),
        page('a', 'A', [['s', 'Source']]),
        page('b', 'B'),
        page('t', 'Target'),
      ],
      { aliases: { 'A duplicate': 'a', 'A alias': 'a' } },
    );

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
    );
    const source = result.nodes.find((node) => node.nodeId === 's');

    expect(result.status).toBe('search_exhausted');
    expect(source?.outgoingOptionCount).toBe(5);
    expect(source?.childCount).toBe(2);
    expect(result.optionsByNode['s']?.map((option) => option.status)).toEqual([
      'child_visit',
      'child_visit',
      'already_visited',
      'target_missing',
      'already_visited',
    ]);
    expect(result.metrics.linksExamined).toBe(6);
    expect(result.metrics.optionsExtracted).toBe(6);
    expect(result.metrics.normalBacktracks).toBe(2);
  });

  it('keeps partial extraction counts explicitly partial', async () => {
    const provider = new FixtureProvider([
      { ...page('s', 'Source', [['a', 'A']]), extractionState: 'partial' },
      page('a', 'A'),
      page('t', 'Target'),
    ]);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
    );
    const source = result.nodes.find((node) => node.nodeId === 's');

    expect(result.status).toBe('incomplete');
    expect(source?.outgoingOptionCount).toBe(1);
    expect(source?.extractionState).toBe('partial');
    expect(source?.status).toBe('failed');
    expect(result.metrics.failedBranchReturns).toBe(0);
  });

  it('preserves the exact observed link label, href and redirect evidence', async () => {
    const source = page('s', 'Source');
    source.options = [
      {
        optionId: 's:0',
        sourceId: 's',
        orderIndex: 0,
        originalHref: '/wiki/Target_alias',
        safeClickUrl: 'https://en.wikipedia.org/wiki/Target_alias',
        observedLabel: 'the portal label',
        context: 'lead paragraph',
        targetReference: 'Target alias',
        targetPageId: null,
        redirectChain: [],
        status: 'pending',
      },
    ];
    const provider = new FixtureProvider(
      [source, page('t', 'Canonical Target')],
      {
        aliases: { 'Target alias': 't' },
      },
    );

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Canonical Target'),
    );

    expect(result.status).toBe('found');
    expect(result.path?.pathClickCount).toBe(1);
    expect(result.path?.steps).toMatchObject([
      {
        position: 1,
        observedLabel: 'the portal label',
        originalHref: '/wiki/Target_alias',
        safeClickUrl: 'https://en.wikipedia.org/wiki/Target_alias',
        context: 'lead paragraph',
        next: { pageId: 't', title: 'Canonical Target' },
        redirectChain: ['Target alias', 'Canonical Target'],
      },
    ]);
  });

  it('keeps provider request counts separate from visit and option metrics', async () => {
    const fixture = new FixtureProvider([
      page('s', 'Source'),
      page('t', 'Target'),
    ]);
    const provider: GraphProvider = {
      kind: 'fixture',
      async resolveArticle(reference, signal) {
        const operation = await fixture.resolveArticle(reference, signal);
        return { ...operation, networkRequests: 1 };
      },
      async getOutgoingOptions(article, signal) {
        const operation = await fixture.getOutgoingOptions(article, signal);
        return { ...operation, networkRequests: 2, cacheHits: 1 };
      },
    };

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Source'),
    );

    expect(result.status).toBe('found');
    expect(result.metrics.uniqueVisits).toBe(1);
    expect(result.metrics.networkRequests).toBe(2);
    expect(result.metrics.cacheHits).toBe(0);
    expect(result.metrics.optionsExtracted).toBe(0);
    expect(result.events.map((event) => event.sequence)).toEqual([1, 2, 3]);
    expect(result.events.at(-1)?.kind).toBe('run_finished');
  });
});

describe('DFS acceptance preflight', () => {
  it('returns an incomplete partial result when bounded event storage refuses an event', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source', [['t', 'Target']]),
      page('t', 'Target'),
    ]);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
      {
        onEvent(event) {
          return event.sequence < 2;
        },
      },
    );

    expect(result.status).toBe('incomplete');
    expect(result.reason).toMatch(/evidence storage limit/);
    expect(result.nodes.map((node) => node.nodeId)).toEqual(['s']);
    expect(result.events.at(-1)?.kind).toBe('run_finished');
    expect(result.events.at(-1)).toMatchObject({
      kind: 'run_finished',
      status: 'incomplete',
    });
  });

  it('rejects a missing source or destination before entering the graph', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source'),
      page('t', 'Target'),
    ]);

    const missingSource = await runDepthFirstSearch(
      provider,
      searchInput('not a fixture article', 'Target'),
    );
    const missingTarget = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'not a fixture article'),
    );

    expect(missingSource.status).toBe('invalid_input');
    expect(missingSource.nodes).toEqual([]);
    expect(missingTarget.status).toBe('invalid_input');
    expect(missingTarget.nodes).toEqual([]);
  });

  it('does not let a callback change a committed terminal result', async () => {
    const provider = new FixtureProvider([
      page('s', 'Source', [['t', 'Target']]),
      page('t', 'Target'),
    ]);
    const controller = new AbortController();

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Source', 'Target'),
      {
        signal: controller.signal,
        onEvent(event) {
          if (event.kind === 'run_finished') controller.abort();
        },
      },
    );

    expect(result.status).toBe('found');
    expect(result.path?.pathClickCount).toBe(1);
    expect(result.events.at(-1)?.kind).toBe('run_finished');
    expect(
      result.events.filter((event) => event.kind === 'run_finished'),
    ).toHaveLength(1);
  });

  it('handles a 5,000-article deep fixture without recursive traversal', async () => {
    const articleCount = 5_000;
    const articles = Array.from({ length: articleCount }, (_unused, index) => {
      const currentId = `p${index}`;
      const next = index + 1;
      const outgoing: Array<[string | null, string]> =
        next < articleCount ? [[`p${next}`, `Page ${next}`]] : [];
      return page(currentId, `Page ${index}`, outgoing);
    });
    const provider = new FixtureProvider(articles);

    const result = await runDepthFirstSearch(
      provider,
      searchInput('Page 0', `Page ${articleCount - 1}`, articleCount),
    );

    expect(result.status).toBe('found');
    expect(result.metrics.uniqueVisits).toBe(articleCount);
    expect(result.metrics.maximumDepth).toBe(articleCount - 1);
    expect(result.path?.pathClickCount).toBe(articleCount - 1);
    expect(result.visitSequence[0]).toBe('p0');
    expect(result.visitSequence.at(-1)).toBe(`p${articleCount - 1}`);
  });
});
