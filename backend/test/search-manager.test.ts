import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { FixtureProvider } from '../src/providers/fixture-provider.js';
import { backtrackingFixture } from '../src/providers/fixtures.js';
import type { GraphProvider } from '../src/providers/graph-provider.js';
import { InMemoryRunStore } from '../src/services/in-memory-run-store.js';
import {
  SearchManager,
  SearchManagerError,
} from '../src/services/search-manager.js';
import { createFixtureSearchManager } from './search-manager-fixture.js';

const input = {
  sourceUrl: 'https://en.wikipedia.org/wiki/Source',
  targetUrl: 'https://en.wikipedia.org/wiki/Destination',
  maxArticles: 5,
};

function delayedLiveProvider(
  kind: GraphProvider['kind'] = 'live',
): GraphProvider {
  const fixture = new FixtureProvider(backtrackingFixture, {
    resolveDelayMs: 30,
  });
  return {
    kind,
    resolveArticle: (reference, signal) =>
      fixture.resolveArticle(reference, signal),
    getOutgoingOptions: (article, signal) =>
      fixture.getOutgoingOptions(article, signal),
  };
}

describe('SearchManager', () => {
  it('starts when the configured SQLite file is corrupt and disables persistence', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'wikipath-corrupt-cache-'));
    const databasePath = join(directory, 'corrupt.sqlite');
    writeFileSync(databasePath, 'not a SQLite database');
    vi.stubEnv('WIKIPATH_WIKIMEDIA_LIVE', 'true');
    vi.stubEnv('WIKIPATH_WIKIMEDIA_CONTACT', 'owner@example.org');
    vi.stubEnv('WIKIPATH_ARTICLE_CACHE_DB_PATH', databasePath);
    vi.stubEnv('WIKIPATH_KIWIX_ENABLED', 'false');
    const manager = new SearchManager();
    try {
      expect(manager.getProviderConfiguration().liveEnabled).toBe(true);
      expect(manager.getArticleCacheStats()).toBeNull();
    } finally {
      await manager.close();
      vi.unstubAllEnvs();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('records the explicitly selected Guided DFS mode on the job', async () => {
    const manager = createFixtureSearchManager();
    const handle = manager.start(
      { ...input, traversalMode: 'guided' },
      'guided-session',
    );
    const result = await handle.completion;

    expect(handle.job.traversalMode).toBe('guided');
    expect(
      manager.getJob(handle.job.jobId, 'guided-session').traversalMode,
    ).toBe('guided');
    expect(result.status).toBe('found');
    expect(result.optionsByNode['1']?.every((option) => option.relevance)).toBe(
      true,
    );
  });

  it('uses the live provider when no provider selection is supplied', async () => {
    const manager = new SearchManager({
      liveEnabled: true,
      liveSettingsStatus: 'validated',
      createProvider: () => delayedLiveProvider(),
    });
    const handle = manager.start(input, 'session-a');
    const observed: number[] = [];
    const unsubscribe = manager.subscribe(
      handle.job.jobId,
      'session-a',
      (event) => {
        observed.push(event.sequence);
      },
    );

    const result = await handle.completion;
    unsubscribe();
    const snapshot = manager.get(handle.job.jobId, 'session-a');
    expect(result.status).toBe('found');
    expect(snapshot.job.state).toBe('found');
    expect(snapshot.job.providerKind).toBe('live');
    expect(snapshot.job.metrics.uniqueVisits).toBe(5);
    expect(result.path?.pathClickCount).toBe(2);
    expect(observed).toEqual(snapshot.events.map((event) => event.sequence));
    expect(snapshot.events.at(-1)?.kind).toBe('run_finished');
  });

  it('validates inputs before allocating a run and rejects when live is disabled', () => {
    const store = new InMemoryRunStore();
    const manager = new SearchManager({ store });
    expect(() =>
      manager.start({ sourceUrl: input.sourceUrl }, 'session-a'),
    ).toThrow(SearchManagerError);
    expect(() => manager.start(input, 'session-a')).toThrowError(
      expect.objectContaining({ code: 'provider_unavailable' }),
    );
    expect(store.size).toBe(0);
  });

  it('allows a local-only run when the Kiwix dataset is enabled and Live is disabled', async () => {
    const manager = new SearchManager({
      liveEnabled: false,
      kiwixEnabled: true,
      createProvider: () => delayedLiveProvider('hybrid'),
    });
    const handle = manager.start(input, 'kiwix-session');
    const result = await handle.completion;
    expect(result.status).toBe('found');
    expect(
      manager.get(handle.job.jobId, 'kiwix-session').job.providerKind,
    ).toBe('hybrid');
  });

  it('allows only one active live run and cancellation is idempotent and owner-checked', async () => {
    const manager = new SearchManager({
      liveEnabled: true,
      liveSettingsStatus: 'validated',
      createProvider: () => delayedLiveProvider(),
    });
    const handle = manager.start(input, 'owner-a');
    expect(() => manager.start(input, 'owner-a')).toThrowError(
      expect.objectContaining({ code: 'active_job_exists' }),
    );
    expect(() => manager.cancel(handle.job.jobId, 'owner-b')).toThrowError(
      expect.objectContaining({ code: 'forbidden' }),
    );
    expect(manager.cancel(handle.job.jobId, 'owner-a')).toBe(true);
    expect(manager.cancel(handle.job.jobId, 'owner-a')).toBe(true);
    const result = await handle.completion;
    expect(result.status).toBe('cancelled');
    expect(manager.get(handle.job.jobId, 'owner-a').job.state).toBe(
      'cancelled',
    );
    expect(manager.cancel(handle.job.jobId, 'owner-a')).toBe(false);
  });

  it('pages entered nodes before terminal finalization and keeps them after cancellation', async () => {
    const slowRoot = { ...backtrackingFixture[0]!, delayMs: 1_000 };
    const manager = createFixtureSearchManager(
      () => new FixtureProvider([slowRoot, ...backtrackingFixture.slice(1)]),
    );
    const handle = manager.start(input, 'session-tree');
    let tree = manager.store.page(handle.job.jobId, 'session-tree', 'nodes');
    for (let attempt = 0; tree.totalCount === 0 && attempt < 20; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      tree = manager.store.page(handle.job.jobId, 'session-tree', 'nodes');
    }
    expect(tree.totalCount).toBe(1);
    expect(
      manager.getJob(handle.job.jobId, 'session-tree').resultAvailable,
    ).toBe(true);

    manager.cancel(handle.job.jobId, 'session-tree');
    const result = await handle.completion;
    const retainedTree = manager.store.page(
      handle.job.jobId,
      'session-tree',
      'nodes',
    );
    expect(result.status).toBe('cancelled');
    expect(retainedTree.totalCount).toBe(1);
    expect(
      manager.getJob(handle.job.jobId, 'session-tree').terminalReason,
    ).toBe('Search cancelled by the user');
  });

  it('stops as incomplete when evidence storage refuses progress records', async () => {
    const manager = createFixtureSearchManager(undefined, {
      store: new InMemoryRunStore({
        maxRecordBytes: 2_400,
        maxTotalBytes: 5_000,
      }),
    });
    const handle = manager.start(input, 'session-a');
    const result = await handle.completion;
    const snapshot = manager.get(handle.job.jobId, 'session-a');
    expect(result.status).toBe('incomplete');
    expect(result.path).toBeNull();
    expect(snapshot.job.state).toBe('incomplete');
    expect(snapshot.events.length).toBeGreaterThan(0);
    expect(snapshot.job.resultAvailable).toBe(false);
  });

  it('caps per-run progress subscribers and releases slots on unsubscribe', async () => {
    const manager = createFixtureSearchManager(undefined, {
      maxSubscribersPerJob: 1,
    });
    const handle = manager.start(input, 'session-a');
    const unsubscribe = manager.subscribe(
      handle.job.jobId,
      'session-a',
      vi.fn(),
    );
    expect(() =>
      manager.subscribe(handle.job.jobId, 'session-a', vi.fn()),
    ).toThrow(SearchManagerError);
    unsubscribe();
    expect(() =>
      manager.subscribe(handle.job.jobId, 'session-a', vi.fn()),
    ).not.toThrow();
    await handle.completion;
  });
});
