import {
  OperationalLimitsSchema,
  PROVISIONAL_LIVE_SETTINGS,
} from '@wikipath/shared';
import { WikipediaRequestScheduler } from './wikipedia-request-scheduler.js';

export const VALIDATED_WIKIMEDIA_LIMITS = OperationalLimitsSchema.parse({
  maxRequests: 100,
  requestTimeoutMs: 15_000,
  minRequestIntervalMs: 1_000,
  maxRunDurationMs: 180_000,
  maxResponseBytes: 5_000_000,
});

export interface MediaWikiEnvironment {
  WIKIPATH_WIKIMEDIA_LIVE?: string;
  WIKIPATH_WIKIMEDIA_CONTACT?: string;
}

export function resolveMediaWikiConfiguration(env?: MediaWikiEnvironment): {
  liveEnabled: boolean;
  userAgent: string;
  limits: typeof VALIDATED_WIKIMEDIA_LIMITS;
  retries: number;
  retryBaseMs: number;
  cacheTtlMs: number;
  cacheMaxEntries: number;
  cacheMaxBytes: number;
} {
  const effectiveEnv = env ?? {
    WIKIPATH_WIKIMEDIA_LIVE: process.env['WIKIPATH_WIKIMEDIA_LIVE'],
    WIKIPATH_WIKIMEDIA_CONTACT: process.env['WIKIPATH_WIKIMEDIA_CONTACT'],
  };
  const liveEnabled =
    effectiveEnv.WIKIPATH_WIKIMEDIA_LIVE?.trim().toLowerCase() === 'true';
  const contact = effectiveEnv.WIKIPATH_WIKIMEDIA_CONTACT?.trim() ?? '';
  const userAgent = contact ? `WikiPathBot/0.1 (mailto:${contact})` : '';

  if (liveEnabled && !contact) {
    throw new Error(
      'Set WIKIPATH_WIKIMEDIA_CONTACT before enabling live Wikipedia requests',
    );
  }

  return {
    liveEnabled,
    userAgent,
    limits: VALIDATED_WIKIMEDIA_LIMITS,
    retries: 2,
    retryBaseMs: 5_000,
    cacheTtlMs: 5 * 60_000,
    cacheMaxEntries: 32,
    cacheMaxBytes: 10_000_000,
  };
}

export function createConfiguredMediaWikiScheduler(
  env?: MediaWikiEnvironment,
): WikipediaRequestScheduler {
  return new WikipediaRequestScheduler(resolveMediaWikiConfiguration(env));
}

export const DEFAULT_WIKIMEDIA_SETTINGS = Object.freeze({
  ...PROVISIONAL_LIVE_SETTINGS,
  liveEnabled: false,
  settingsStatus: 'policy_reviewed_contact_required' as const,
  limits: VALIDATED_WIKIMEDIA_LIMITS,
});
