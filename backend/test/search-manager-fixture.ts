import { FixtureProvider } from '../src/providers/fixture-provider.js';
import { backtrackingFixture } from '../src/providers/fixtures.js';
import type { GraphProvider } from '../src/providers/graph-provider.js';
import {
  SearchManager,
  type SearchManagerOptions,
} from '../src/services/search-manager.js';

type TestManagerOptions = Omit<
  SearchManagerOptions,
  'createProvider' | 'liveEnabled' | 'liveSettingsStatus'
>;

export function createFixtureSearchManager(
  createProvider: (runId: string) => GraphProvider = () =>
    new FixtureProvider(backtrackingFixture),
  options: TestManagerOptions = {},
): SearchManager {
  return new SearchManager({
    ...options,
    liveEnabled: true,
    liveSettingsStatus: 'validated',
    createProvider,
  });
}
