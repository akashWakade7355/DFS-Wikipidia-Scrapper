import { describe, expect, it } from 'vitest';
import type { ArticleIdentity, NavigationPath } from '@wikipath/shared';
import {
  getTreePathHighlight,
  navigationEdgeKey,
} from '../src/tree-path-highlight.js';

function identity(pageId: string): ArticleIdentity {
  return {
    pageId,
    title: pageId,
    canonicalUrl: `https://en.wikipedia.org/wiki/${pageId}`,
    namespace: 0,
    requestedReference: pageId,
    redirectChain: [],
  };
}

function step(
  fromId: string,
  toId: string,
  optionId = `${fromId}:${toId}`,
): NavigationPath['steps'][number] {
  return {
    position: 1,
    from: identity(fromId),
    optionId,
    observedLabel: `observed ${toId}`,
    originalHref: `/wiki/${toId}`,
    safeClickUrl: `https://en.wikipedia.org/wiki/${toId}`,
    context: null,
    next: identity(toId),
    redirectChain: [],
  };
}

describe('exact path visualization records', () => {
  it('highlights only nodes and edges present in the reconstructed navigation path', () => {
    const path = {
      source: identity('source'),
      pathClickCount: 2,
    };
    const pathSteps = [
      step('source', 'branch', 'source:1'),
      step('branch', 'target'),
    ];
    const visible = new Set([
      'source',
      'branch',
      'target',
      'explored-dead-end',
    ]);

    const highlight = getTreePathHighlight(path, pathSteps, visible);

    expect([...highlight.nodeIds]).toEqual(['source', 'branch', 'target']);
    expect([...highlight.edgeKeys]).toEqual([
      navigationEdgeKey('source', 'source:1', 'branch'),
      navigationEdgeKey('branch', 'branch:target', 'target'),
    ]);
    expect(highlight.visibleArticleCount).toBe(3);
    expect(highlight.hiddenArticleCount).toBe(0);
  });

  it('reports route articles beyond the visible tree window without inferring them', () => {
    const path = {
      source: identity('page-0'),
      pathClickCount: 120,
    };
    const visibleSteps = Array.from({ length: 99 }, (_unused, index) =>
      step(`page-${index}`, `page-${index + 1}`),
    );
    const visible = new Set(
      Array.from({ length: 100 }, (_unused, index) => `page-${index}`),
    );

    const highlight = getTreePathHighlight(path, visibleSteps, visible);

    expect(highlight.visibleArticleCount).toBe(100);
    expect(highlight.hiddenArticleCount).toBe(21);
    expect(highlight.nodeIds.has('page-120')).toBe(false);
    expect(
      highlight.edgeKeys.has(
        navigationEdgeKey('page-119', 'page-119:page-120', 'page-120'),
      ),
    ).toBe(false);
  });
});
