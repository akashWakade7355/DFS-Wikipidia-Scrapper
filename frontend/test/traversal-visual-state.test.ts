import { describe, expect, it } from 'vitest';
import { SearchInputSchema, TraversalEventSchema } from '@wikipath/shared';
import { runDepthFirstSearch } from '../../backend/src/algorithms/dfs.js';
import { FixtureProvider } from '../../backend/src/providers/fixture-provider.js';
import { backtrackingFixture } from '../../backend/src/providers/fixtures.js';
import { getTraversalVisualCue } from '../src/traversal-visual-state.js';

describe('DFS traversal visual cues', () => {
  it('maps recorded fixture events to ordered entry, option and return cues', async () => {
    const result = await runDepthFirstSearch(
      new FixtureProvider(backtrackingFixture),
      SearchInputSchema.parse({
        sourceUrl: 'https://en.wikipedia.org/wiki/Source',
        targetUrl: 'https://en.wikipedia.org/wiki/Destination',
        maxArticles: 1_000,
      }),
      { jobId: 'visual-cue-fixture' },
    );

    const cues = result.events
      .map(getTraversalVisualCue)
      .filter((cue) => cue !== null);

    expect(result.status).toBe('found');
    expect(
      cues.filter((cue) => cue.kind === 'entry').map((cue) => cue.nodeId),
    ).toEqual(result.visitSequence);
    expect(
      cues
        .filter((cue) => cue.kind === 'return')
        .map(({ fromNodeId, toNodeId }) => [fromNodeId, toNodeId]),
    ).toEqual([
      ['4', '2'],
      ['2', '1'],
    ]);
    expect(
      cues.some((cue) => cue.kind === 'option' && cue.status === 'considered'),
    ).toBe(true);
  });

  it('maps a skipped link to an option status and ignores non-visual events', async () => {
    const result = await runDepthFirstSearch(
      new FixtureProvider(backtrackingFixture),
      SearchInputSchema.parse({
        sourceUrl: 'https://en.wikipedia.org/wiki/Source',
        targetUrl: 'https://en.wikipedia.org/wiki/Destination',
        maxArticles: 1_000,
      }),
      { jobId: 'visual-cue-skipped-fixture' },
    );
    const considered = result.events.find(
      (event) => event.kind === 'link_considered',
    );
    expect(considered).toBeDefined();
    if (!considered || considered.kind !== 'link_considered') return;

    const skipped = TraversalEventSchema.parse({
      ...considered,
      kind: 'link_skipped',
      reason: 'already_visited',
    });

    expect(getTraversalVisualCue(skipped)).toEqual({
      kind: 'option',
      nodeId: considered.nodeId,
      optionId: considered.optionId,
      sequence: considered.sequence,
      status: 'skipped',
    });
    expect(getTraversalVisualCue(result.events[0]!)).toBeNull();
  });
});
