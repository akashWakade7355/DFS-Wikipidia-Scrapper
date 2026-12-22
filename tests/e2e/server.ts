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
const manager = new SearchManager({
  liveEnabled: true,
  liveSettingsStatus: 'validated',
  createProvider: () =>
    new FixtureProvider([...backtrackingFixture, guidedSource, slowSource]),
});
const app = createApp({ manager });
const host = '127.0.0.1';
const port = Number(process.env['PORT'] ?? '3002');

app.listen(port, host, () => {
  process.stdout.write(
    `WikiPath E2E API listening on http://${host}:${port}\n`,
  );
});
