import { describe, expect, it } from 'vitest';
import { backtrackingFixture } from '../src/providers/fixtures.js';
import { FixtureProvider } from '../src/providers/fixture-provider.js';
import { GraphProviderError } from '../src/providers/graph-provider.js';

describe('FixtureProvider', () => {
  it('resolves aliases to one canonical identity', async () => {
    const provider = new FixtureProvider(backtrackingFixture, {
      aliases: { 'Old destination name': '5' },
    });

    const alias = (await provider.resolveArticle('Old destination name')).value;
    const canonical = (await provider.resolveArticle('Destination')).value;

    expect(alias.pageId).toBe(canonical.pageId);
    expect(alias.title).toBe('Destination');
    expect(alias.redirectChain).toEqual([
      'Old destination name',
      'Destination',
    ]);
  });

  it('preserves fixture option order and labels exactly', async () => {
    const provider = new FixtureProvider(backtrackingFixture);
    const source = (await provider.resolveArticle('Source')).value;
    const result = await provider.getOutgoingOptions(source);
    const observation = result.value;

    expect(observation.providerKind).toBe('fixture');
    expect(observation.options.map((link) => link.observedLabel)).toEqual([
      'first branch',
      'second branch',
    ]);
    expect(observation.options.map((link) => link.orderIndex)).toEqual([0, 1]);
    expect(observation.outgoingOptionCount).toBe(2);
    expect(result.networkRequests).toBe(0);
    expect(result.cacheHits).toBe(0);
  });

  it('classifies missing articles and configured retrieval failures', async () => {
    const provider = new FixtureProvider(backtrackingFixture, {
      failures: {
        'page:2': {
          code: 'temporary_failure',
          message: 'fixture fetch failed',
        },
      },
    });

    await expect(
      provider.resolveArticle('not a fixture page'),
    ).rejects.toMatchObject({
      code: 'missing_article',
    });
    const branch = (await provider.resolveArticle('First branch')).value;
    await expect(provider.getOutgoingOptions(branch)).rejects.toMatchObject({
      code: 'temporary_failure',
      message: 'fixture fetch failed',
    });
  });

  it('honors AbortSignal during a provider delay', async () => {
    const delayed = backtrackingFixture.map((article) =>
      article.identity.pageId === '2'
        ? { ...article, delayMs: 1_000 }
        : article,
    );
    const provider = new FixtureProvider(delayed);
    const branch = (await provider.resolveArticle('First branch')).value;
    const controller = new AbortController();
    const pending = provider.getOutgoingOptions(branch, controller.signal);
    setTimeout(() => controller.abort(), 5);

    await expect(pending).rejects.toBeInstanceOf(GraphProviderError);
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' });
  });
});
