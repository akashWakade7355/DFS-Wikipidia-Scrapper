import {
  OperationalLimitsSchema,
  PROVISIONAL_LIVE_SETTINGS,
} from '@wikipath/shared';
import {
  DEFAULT_ARTICLE_CACHE_MAX_BYTES,
  DEFAULT_ARTICLE_CACHE_TTL_MS,
  resolveArticleCachePath,
} from './sqlite-article-cache.js';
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
  WIKIPATH_ARTICLE_CACHE_DB_PATH?: string;
  WIKIPATH_ARTICLE_CACHE_MAX_BYTES?: string;
  WIKIPATH_ARTICLE_CACHE_TTL_MS?: string;
}

function positiveInteger(
  value: string | undefined,
  fallback: number,
  name: string,
): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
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
  articleCachePath: string;
  articleCacheMaxBytes: number;
  articleCacheTtlMs: number;
} {
  const effectiveEnv = env ?? {
    WIKIPATH_WIKIMEDIA_LIVE: process.env['WIKIPATH_WIKIMEDIA_LIVE'],
    WIKIPATH_WIKIMEDIA_CONTACT: process.env['WIKIPATH_WIKIMEDIA_CONTACT'],
    WIKIPATH_ARTICLE_CACHE_DB_PATH:
      process.env['WIKIPATH_ARTICLE_CACHE_DB_PATH'],
    WIKIPATH_ARTICLE_CACHE_MAX_BYTES:
      process.env['WIKIPATH_ARTICLE_CACHE_MAX_BYTES'],
    WIKIPATH_ARTICLE_CACHE_TTL_MS: process.env['WIKIPATH_ARTICLE_CACHE_TTL_MS'],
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
    articleCachePath: resolveArticleCachePath(
      effectiveEnv.WIKIPATH_ARTICLE_CACHE_DB_PATH,
    ),
    articleCacheMaxBytes: positiveInteger(
      effectiveEnv.WIKIPATH_ARTICLE_CACHE_MAX_BYTES,
      DEFAULT_ARTICLE_CACHE_MAX_BYTES,
      'WIKIPATH_ARTICLE_CACHE_MAX_BYTES',
    ),
    articleCacheTtlMs: positiveInteger(
      effectiveEnv.WIKIPATH_ARTICLE_CACHE_TTL_MS,
      DEFAULT_ARTICLE_CACHE_TTL_MS,
      'WIKIPATH_ARTICLE_CACHE_TTL_MS',
    ),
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
