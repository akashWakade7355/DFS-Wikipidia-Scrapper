import { createApp } from '../../backend/src/app.js';
import {
  FixtureProvider,
  type FixtureArticle,
} from '../../backend/src/providers/fixture-provider.js';
import { backtrackingFixture } from '../../backend/src/providers/fixtures.js';
import { InMemoryRunStore } from '../../backend/src/services/in-memory-run-store.js';
import { SearchManager } from '../../backend/src/services/search-manager.js';

const template = backtrackingFixture[0]!;
const deepChainSize = 10_000;

function articleIdentity(index: number) {
  const title =
    index === 0
      ? 'Deep source'
      : index === deepChainSize - 1
        ? 'Deep destination'
        : `Deep article ${index}`;
  const slug = encodeURIComponent(title.replaceAll(' ', '_'));
  return {
    ...template.identity,
    pageId: `deep-${index}`,
    title,
    canonicalUrl: `https://en.wikipedia.org/wiki/${slug}`,
    requestedReference: title,
  };
}

const deepChain: FixtureArticle[] = Array.from(
  { length: deepChainSize },
  (_unused, index) => {
    const identity = articleIdentity(index);
    if (index === deepChainSize - 1) return { identity, options: [] };
    const nextIdentity = articleIdentity(index + 1);
    return {
      identity,
      options: [
        {
          ...template.options[0]!,
          optionId: `${identity.pageId}:0`,
          sourceId: identity.pageId,
          orderIndex: 0,
          originalHref: nextIdentity.canonicalUrl.replace(
            'https://en.wikipedia.org',
            '',
          ),
          safeClickUrl: nextIdentity.canonicalUrl,
          observedLabel: nextIdentity.title,
          targetReference: nextIdentity.title,
          targetPageId: nextIdentity.pageId,
          status: 'pending',
        },
      ],
    };
  },
);

const highDegreeSource: FixtureArticle = {
  identity: {
    ...template.identity,
    pageId: 'high-degree-source',
    title: 'High degree source',
    canonicalUrl: 'https://en.wikipedia.org/wiki/High_degree_source',
    requestedReference: 'High degree source',
  },
  options: Array.from({ length: 2_000 }, (_unused, index) => {
    const title =
      index === 1_999
        ? 'Needle target article'
        : `High degree article ${index + 1}`;
    const slug = encodeURIComponent(title.replaceAll(' ', '_'));
    return {
      ...template.options[0]!,
      optionId: `high-degree-source:${index}`,
      sourceId: 'high-degree-source',
      orderIndex: index,
      originalHref: `/wiki/${slug}`,
      safeClickUrl: `https://en.wikipedia.org/wiki/${slug}`,
      observedLabel:
        index === 9_999
          ? 'Needle target article'
          : `High degree link ${index + 1}`,
      context: `Fixture context ${index + 1}`,
      targetReference: title,
      targetPageId: 'high-degree-target',
      status: 'pending',
    };
  }),
};
const highDegreeTarget: FixtureArticle = {
  identity: {
    ...template.identity,
    pageId: 'high-degree-target',
    title: 'High degree target',
    canonicalUrl: 'https://en.wikipedia.org/wiki/High_degree_target',
    requestedReference: 'High degree target',
  },
  options: [],
};

const manager = new SearchManager({
  store: new InMemoryRunStore({
    maxJobs: 20,
    maxRecordBytes: 250_000_000,
    maxTotalBytes: 1_000_000_000,
  }),
  liveEnabled: true,
  liveSettingsStatus: 'validated',
  createProvider: () =>
    new FixtureProvider([...deepChain, highDegreeSource, highDegreeTarget]),
});
const app = createApp({ manager });
const host = '127.0.0.1';
const port = Number(process.env['PORT'] ?? '3104');

app.listen(port, host, () => {
  process.stdout.write(
    `WikiPath performance fixture API listening on http://${host}:${port}\n`,
  );
});
