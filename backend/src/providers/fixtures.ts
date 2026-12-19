import type { ArticleIdentity, LinkOption } from '@wikipath/shared';
import type { FixtureArticle } from './fixture-provider.js';

function identity(pageId: string, title: string): ArticleIdentity {
  return {
    pageId,
    title,
    canonicalUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`,
    namespace: 0,
    requestedReference: title,
    redirectChain: [],
  };
}

function option(
  sourceId: string,
  index: number,
  targetId: string,
  targetTitle: string,
  label: string,
): LinkOption {
  return {
    optionId: `${sourceId}:${index}`,
    sourceId,
    orderIndex: index,
    originalHref: `/wiki/${encodeURIComponent(targetTitle.replaceAll(' ', '_'))}`,
    safeClickUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(targetTitle.replaceAll(' ', '_'))}`,
    observedLabel: label,
    context: null,
    targetReference: targetTitle,
    targetPageId: targetId,
    redirectChain: [],
    status: 'pending',
  };
}

export const backtrackingFixture: FixtureArticle[] = [
  {
    identity: identity('1', 'Source'),
    options: [
      option('1', 0, '2', 'First branch', 'first branch'),
      option('1', 1, '3', 'Second branch', 'second branch'),
    ],
  },
  {
    identity: identity('2', 'First branch'),
    options: [option('2', 0, '4', 'Dead end', 'dead end')],
  },
  {
    identity: identity('3', 'Second branch'),
    options: [option('3', 0, '5', 'Destination', 'destination link')],
  },
  { identity: identity('4', 'Dead end'), options: [] },
  { identity: identity('5', 'Destination'), options: [] },
];
