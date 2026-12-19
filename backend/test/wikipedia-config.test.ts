import { describe, expect, it } from 'vitest';
import {
  createConfiguredMediaWikiScheduler,
  resolveMediaWikiConfiguration,
  VALIDATED_WIKIMEDIA_LIMITS,
} from '../src/services/wikipedia-config.js';

describe('Wikimedia live configuration', () => {
  it('keeps live requests disabled until explicitly enabled with a contact', () => {
    const configuration = resolveMediaWikiConfiguration({});
    expect(configuration).toMatchObject({
      liveEnabled: false,
      userAgent: '',
      limits: {
        maxRequests: 100,
        requestTimeoutMs: 15_000,
        minRequestIntervalMs: 1_000,
        maxRunDurationMs: 180_000,
        maxResponseBytes: 5_000_000,
      },
      retries: 2,
      retryBaseMs: 5_000,
      cacheTtlMs: 300_000,
      cacheMaxEntries: 32,
      cacheMaxBytes: 10_000_000,
    });
    expect(VALIDATED_WIKIMEDIA_LIMITS.maxRequests).toBe(100);
    expect(() =>
      createConfiguredMediaWikiScheduler({ WIKIPATH_WIKIMEDIA_LIVE: 'true' }),
    ).toThrow(/CONTACT/);
  });

  it('creates the policy-shaped bot identity only from an operator contact', () => {
    const configuration = resolveMediaWikiConfiguration({
      WIKIPATH_WIKIMEDIA_LIVE: 'true',
      WIKIPATH_WIKIMEDIA_CONTACT: 'owner@example.org',
    });
    expect(configuration.liveEnabled).toBe(true);
    expect(configuration.userAgent).toBe(
      'WikiPathBot/0.1 (mailto:owner@example.org)',
    );
    expect(() =>
      createConfiguredMediaWikiScheduler({
        WIKIPATH_WIKIMEDIA_LIVE: 'true',
        WIKIPATH_WIKIMEDIA_CONTACT: 'not-an-email',
      }),
    ).toThrow(/operator email/);
  });
});
