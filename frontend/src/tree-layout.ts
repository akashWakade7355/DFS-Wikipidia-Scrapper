import type { ArticleNode } from '@wikipath/shared';

export type TreeLayoutState = {
  positions: Map<string, { x: number; y: number }>;
  nextLaneByDepth: Map<number, number>;
};

export function emptyTreeLayout(): TreeLayoutState {
  return { positions: new Map(), nextLaneByDepth: new Map() };
}

/** Add first-visit nodes without moving positions already assigned to this run. */
export function appendTreeLayout(
  previous: TreeLayoutState,
  nodes: readonly Pick<ArticleNode, 'nodeId' | 'depth'>[],
): TreeLayoutState {
  const positions = new Map(previous.positions);
  const nextLaneByDepth = new Map(previous.nextLaneByDepth);

  for (const node of nodes) {
    if (positions.has(node.nodeId)) continue;
    const lane = nextLaneByDepth.get(node.depth) ?? 0;
    positions.set(node.nodeId, { x: lane * 240, y: node.depth * 145 });
    nextLaneByDepth.set(node.depth, lane + 1);
  }

  return { positions, nextLaneByDepth };
}

/** Layout a complete supplied prefix with stable per-depth first-visit lanes. */
export function layoutTree(
  nodes: readonly Pick<ArticleNode, 'nodeId' | 'depth'>[],
): TreeLayoutState {
  return appendTreeLayout(emptyTreeLayout(), nodes);
}
