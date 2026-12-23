import type { NavigationPath } from '@wikipath/shared';

export type NavigationPathSummary = Pick<
  NavigationPath,
  'source' | 'pathClickCount'
>;

export function navigationEdgeKey(
  fromNodeId: string,
  optionId: string,
  toNodeId: string,
): string {
  return JSON.stringify([fromNodeId, optionId, toNodeId]);
}

export function getTreePathHighlight(
  path: NavigationPathSummary | null,
  steps: NavigationPath['steps'],
  visibleNodeIds: ReadonlySet<string>,
) {
  const nodeIds = new Set<string>();
  const edgeKeys = new Set<string>();
  if (!path) {
    return {
      nodeIds,
      edgeKeys,
      visibleArticleCount: 0,
      hiddenArticleCount: 0,
    };
  }

  nodeIds.add(path.source.pageId);
  for (const step of steps) {
    nodeIds.add(step.from.pageId);
    nodeIds.add(step.next.pageId);
    edgeKeys.add(
      navigationEdgeKey(step.from.pageId, step.optionId, step.next.pageId),
    );
  }

  const visibleArticleCount = [...nodeIds].filter((nodeId) =>
    visibleNodeIds.has(nodeId),
  ).length;
  return {
    nodeIds,
    edgeKeys,
    visibleArticleCount,
    hiddenArticleCount: Math.max(
      0,
      path.pathClickCount + 1 - visibleArticleCount,
    ),
  };
}
