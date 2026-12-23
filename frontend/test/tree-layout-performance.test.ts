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
  it('lays out every article in a 10,000-node deep chain', () => {
    const count = 10_000;
    const nodes = Array.from({ length: count }, (_unused, index) =>
      node(`p${index}`, index === 0 ? null : `p${index - 1}`, index),
    );

    const layout = layoutTree(nodes);

    expect(layout.positions.size).toBe(count);
    expect(layout.positions.get('p9999')).toEqual({ x: 0, y: 9999 * 145 });
  });

  it('adds wide-branch nodes without overlap or moving existing nodes', () => {
    const initial = layoutTree([
      node('root', null, 0),
      node('first', 'root', 1),
      node('second', 'root', 1),
    ]);
    const originalPositions = new Map(initial.positions);

    const expanded = appendTreeLayout(initial, [node('third', 'root', 1)]);

    expect(expanded.positions.get('first')?.x).toBeLessThan(
      expanded.positions.get('second')!.x,
    );
    expect(expanded.positions.get('second')?.x).toBeLessThan(
      expanded.positions.get('third')!.x,
    );
    for (const [nodeId, position] of originalPositions) {
      expect(expanded.positions.get(nodeId)).toEqual(position);
    }
    expect(
      new Set([...expanded.positions.values()].map(({ x, y }) => `${x}:${y}`))
        .size,
    ).toBe(expanded.positions.size);
  });

  it('places direct children below their parent in a top-to-bottom tree', () => {
    const layout = layoutTree([
      node('root', null, 0),
      node('child-a', 'root', 1),
      node('child-b', 'root', 1),
      node('grandchild', 'child-a', 2),
    ]);

    expect(layout.positions.get('child-a')?.y).toBeGreaterThan(
      layout.positions.get('root')!.y,
    );
    expect(layout.positions.get('grandchild')?.y).toBeGreaterThan(
      layout.positions.get('child-a')!.y,
    );
  });
});
