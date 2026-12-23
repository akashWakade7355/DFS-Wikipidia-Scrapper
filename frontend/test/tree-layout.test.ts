import { describe, expect, it } from 'vitest';
import type { ArticleNode } from '@wikipath/shared';
import { appendTreeLayout, layoutTree } from '../src/tree-layout.js';

function node(
  nodeId: string,
  parentId: string | null,
  depth: number,
): Pick<ArticleNode, 'nodeId' | 'parentId' | 'depth'> {
  return { nodeId, parentId, depth };
}

describe('progressive exploration tree layout', () => {
  it('lays out a deep 100,000-node tree without a visibility limit', () => {
    const count = 100_000;
    const nodes = Array.from({ length: count }, (_unused, index) =>
      node(`p${index}`, index === 0 ? null : `p${index - 1}`, index),
    );

    const layout = layoutTree(nodes);

    expect(layout.positions.size).toBe(count);
    expect(layout.positions.get('p99')).toEqual({ x: 0, y: 99 * 145 });
    expect(layout.positions.get('p99999')).toEqual({ x: 0, y: 99999 * 145 });
  });

  it('keeps sibling first-visit order and positions stable as pages append', () => {
    const initial = layoutTree([
      node('root', null, 0),
      node('first', 'root', 1),
      node('second', 'root', 1),
    ]);
    const firstPosition = initial.positions.get('first');
    const secondPosition = initial.positions.get('second');
    const expanded = appendTreeLayout(initial, [node('third', 'root', 1)]);

    expect(firstPosition?.x).toBeLessThan(secondPosition!.x);
    expect(secondPosition?.x).toBeLessThan(expanded.positions.get('third')!.x);
    expect(expanded.positions.get('first')).toEqual(firstPosition);
    expect(expanded.positions.get('second')).toEqual(secondPosition);
  });
});
