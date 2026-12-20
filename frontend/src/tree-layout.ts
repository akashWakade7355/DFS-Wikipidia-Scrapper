import type { ArticleNode } from '@wikipath/shared';

export interface TreeLayout {
  rendered: ArticleNode[];
  positions: Map<string, { x: number; y: number }>;
}

/** Lay out only the bounded canvas window using an iterative postorder walk. */
export function layoutTree(
  nodes: ArticleNode[],
  nodeLimit: number,
): TreeLayout {
  const visibleNodes = nodes.slice(0, nodeLimit);
  const children = new Map<string, ArticleNode[]>();
  for (const node of visibleNodes) {
    if (node.parentId === null) continue;
    const siblings = children.get(node.parentId) ?? [];
    siblings.push(node);
    children.set(node.parentId, siblings);
  }

  const root = visibleNodes.find((node) => node.parentId === null);
  const positions = new Map<string, { x: number; y: number }>();
  if (!root || nodeLimit < 1) return { rendered: [], positions };

  const frames = [{ node: root, nextChild: 0 }];
  const visited = new Set<string>([root.nodeId]);
  let leaf = 0;

  while (frames.length > 0) {
    const frame = frames.at(-1)!;
    const descendants = children.get(frame.node.nodeId) ?? [];
    const nextChild = descendants[frame.nextChild];
    if (nextChild) {
      frame.nextChild += 1;
      if (!visited.has(nextChild.nodeId)) {
        visited.add(nextChild.nodeId);
        frames.push({ node: nextChild, nextChild: 0 });
      }
      continue;
    }

    const childXs = descendants.flatMap((child) => {
      const position = positions.get(child.nodeId);
      return position ? [position.x] : [];
    });
    const x = childXs.length
      ? (childXs[0]! + childXs.at(-1)!) / 2
      : leaf++ * 230;
    positions.set(frame.node.nodeId, { x, y: frame.node.depth * 145 });
    frames.pop();
  }

  return {
    rendered: visibleNodes.filter((node) => positions.has(node.nodeId)),
    positions,
  };
}
