import { describe, expect, it } from 'vitest';
import type { ArticleIdentity, LinkOption } from '@wikipath/shared';
import {
  normalizeTitle,
  rankGuidedOptions,
} from '../src/algorithms/relevance-scoring.js';

const target: ArticleIdentity = {
  pageId: 'ai',
  title: 'Artificial intelligence',
  canonicalUrl: 'https://en.wikipedia.org/wiki/Artificial_intelligence',
  namespace: 0,
  requestedReference: 'Artificial intelligence',
  redirectChain: [],
};

function option(
  orderIndex: number,
  targetReference: string,
  observedLabel: string | null = targetReference,
  targetPageId: string | null = null,
  context: string | null = null,
): LinkOption {
  return {
    optionId: `source:${orderIndex}`,
    sourceId: 'source',
    orderIndex,
    originalHref: `/wiki/${targetReference.replaceAll(' ', '_')}`,
    safeClickUrl: `https://en.wikipedia.org/wiki/${targetReference.replaceAll(' ', '_')}`,
    observedLabel,
    context,
    targetReference,
    targetPageId,
    redirectChain: [],
    status: 'pending',
  };
}

describe('guided relevance scoring', () => {
  it('normalizes underscores, case and punctuation deterministically', () => {
    expect(normalizeTitle('Artificial_intelligence!')).toBe(
      'artificial intelligence',
    );
  });

  it('gives a verified canonical identity the highest score', () => {
    const ranked = rankGuidedOptions(
      [
        option(0, 'Artificial intelligence', 'AI article'),
        option(1, 'Artificial intelligence', 'same title', 'ai'),
      ],
      target,
    );

    expect(ranked.candidateOrder).toEqual([1, 0]);
    expect(ranked.options.map((entry) => entry.orderIndex)).toEqual([0, 1]);
    expect(ranked.options[1]?.relevance).toMatchObject({
      score: 1_000,
      canonicalIdentityMatch: true,
      guidedOrder: 1,
    });
    expect(ranked.options[0]?.relevance).toMatchObject({
      score: 950,
      exactTitleMatch: true,
      canonicalIdentityMatch: false,
      guidedOrder: 2,
    });
  });

  it('uses deterministic title, keyword and local-context signals with original-order ties', () => {
    const options = [
      option(
        0,
        'Computational linguistics',
        'Language and learning',
        null,
        'Artificial intelligence research',
      ),
      option(1, 'Artificial intelligence', 'AI'),
      option(2, 'Artificial intelligence', 'AI'),
    ];
    const first = rankGuidedOptions(options, target);
    const second = rankGuidedOptions(options, target);

    expect(first).toEqual(second);
    expect(first.candidateOrder).toEqual([1, 2, 0]);
    expect(first.options[0]?.relevance?.contextOverlap).toBeGreaterThan(0);
    expect(first.options[0]?.relevance?.score).toBeLessThan(950);
  });
});
