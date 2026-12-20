import { describe, expect, it } from 'vitest';
import type { ArticleNode } from '@wikipath/shared';
import { layoutTree } from '../src/tree-layout.js';

function node(
  nodeId: string,
  parentId: string | null,
  depth: number,
): ArticleNode {
  return {
    nodeId,
    article: {
      pageId: nodeId,
      title: nodeId,
      canonicalUrl: `https://en.wikipedia.org/wiki/${nodeId}`,
      namespace: 0,
      requestedReference: nodeId,
      redirectChain: [],
    },
    parentId,
    incomingOptionId: parentId ? `${parentId}:${nodeId}` : null,
    depth,
    visitSequence: depth + 1,
    status: 'visited',
    extractionState: 'complete',
    outgoingOptionCount: 0,
    childCount: 0,
    revisionId: null,
    retrievedAt: null,
  };
}

describe('bounded exploration tree layout', () => {
  it('lays out a 100,000-node deep chain iteratively and processes only the canvas window', () => {
    const count = 100_000;
    const nodes = Array.from({ length: count }, (_unused, index) =>
      node(`p${index}`, index === 0 ? null : `p${index - 1}`, index),
    );

    const layout = layoutTree(nodes, 100);

    expect(layout.rendered).toHaveLength(100);
    expect(layout.positions.size).toBe(100);
    expect(layout.rendered.at(-1)?.nodeId).toBe('p99');
    expect(layout.positions.get('p99')?.y).toBe(99 * 145);
    expect(layout.positions.has('p100')).toBe(false);
  });

  it('keeps sibling first-visit order from left to right', () => {
    const layout = layoutTree(
      [
        node('root', null, 0),
        node('first', 'root', 1),
        node('second', 'root', 1),
        node('third', 'root', 1),
      ],
      100,
    );

    expect(layout.positions.get('first')?.x).toBeLessThan(
      layout.positions.get('second')!.x,
    );
    expect(layout.positions.get('second')?.x).toBeLessThan(
      layout.positions.get('third')!.x,
    );
  });
});
