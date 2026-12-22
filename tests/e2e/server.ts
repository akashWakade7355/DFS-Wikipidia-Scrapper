import { createApp } from '../../backend/src/app.js';
import {
  FixtureProvider,
  type FixtureArticle,
} from '../../backend/src/providers/fixture-provider.js';
import { backtrackingFixture } from '../../backend/src/providers/fixtures.js';
import { SearchManager } from '../../backend/src/services/search-manager.js';

const sourceFixture = backtrackingFixture[0]!;
const guidedSource: FixtureArticle = {
  identity: {
    ...sourceFixture.identity,
    pageId: 'guided-source',
    title: 'Guided source',
    canonicalUrl: 'https://en.wikipedia.org/wiki/Guided_source',
    requestedReference: 'Guided source',
  },
  options: [
    {
      ...sourceFixture.options[0]!,
      optionId: 'guided-source:0',
      sourceId: 'guided-source',
      orderIndex: 0,
    },
    {
      ...backtrackingFixture[2]!.options[0]!,
      optionId: 'guided-source:1',
      sourceId: 'guided-source',
      orderIndex: 1,
    },
  ],
};
const slowSource: FixtureArticle = {
  identity: {
    ...sourceFixture.identity,
    pageId: 'slow',
    title: 'SlowSource',
    canonicalUrl: 'https://en.wikipedia.org/wiki/SlowSource',
    requestedReference: 'SlowSource',
  },
  options: sourceFixture.options.map((option, index) => ({
    ...option,
    optionId: `slow:${index}`,
    sourceId: 'slow',
  })),
  delayMs: 10_000,
};
const inspectorSource: FixtureArticle = {
  identity: {
    ...sourceFixture.identity,
    pageId: 'inspector-source',
    title: 'Inspector source',
    canonicalUrl: 'https://en.wikipedia.org/wiki/Inspector_source',
    requestedReference: 'Inspector source',
  },
  options: Array.from({ length: 60 }, (_, index) => {
    const targetTitle =
      index === 0 ? 'Destination' : `Inspector option ${index + 1}`;
    const canonicalPart = encodeURIComponent(targetTitle.replaceAll(' ', '_'));
    return {
      ...sourceFixture.options[0]!,
      optionId: `inspector-source:${index}`,
      sourceId: 'inspector-source',
      orderIndex: index,
      originalHref: `/wiki/${canonicalPart}`,
      safeClickUrl: `https://en.wikipedia.org/wiki/${canonicalPart}`,
      observedLabel:
        index === 59
          ? 'Needle article link'
          : index === 0
            ? 'Visited article link'
            : `Inspector link ${index + 1}`,
      targetReference: targetTitle,
      targetPageId: index === 0 ? '5' : null,
      status: 'pending',
    };
  }),
};
const manager = new SearchManager({
  liveEnabled: true,
  liveSettingsStatus: 'validated',
  createProvider: () =>
    new FixtureProvider([
      ...backtrackingFixture,
      guidedSource,
      slowSource,
      inspectorSource,
    ]),
});
const app = createApp({ manager });
const host = '127.0.0.1';
const port = Number(process.env['PORT'] ?? '3002');

app.listen(port, host, () => {
  process.stdout.write(
    `WikiPath E2E API listening on http://${host}:${port}\n`,
  );
});
