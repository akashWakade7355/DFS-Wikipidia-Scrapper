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
import { openSync, readSync, closeSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { homedir } from 'node:os';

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
  WIKIPATH_KIWIX_ENABLED?: string;
  WIKIPATH_KIWIX_BASE_URL?: string;
  WIKIPATH_KIWIX_BOOK_NAME?: string;
  WIKIPATH_KIWIX_ZIM_PATH?: string;
}

export interface KiwixConfiguration {
  enabled: boolean;
  available: boolean;
  bookName: string;
  baseUrl: string;
  zimPath: string;
  snapshotVersion: string | null;
  unavailableReason: string | null;
}

const DEFAULT_KIWIX_BOOK = 'wikipedia_en_computer_nopic_2026-12';
const DEFAULT_KIWIX_ZIM = join(
  homedir(),
  'WikiPathData',
  'zim',
  `${DEFAULT_KIWIX_BOOK}.zim`,
);

function sha256File(path: string): string {
  const descriptor = openSync(path, 'r');
  const hasher = createHash('sha256');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytesRead = 0;
    do {
      bytesRead = readSync(descriptor, buffer, 0, buffer.length, null);
      if (bytesRead > 0) hasher.update(buffer.subarray(0, bytesRead));
    } while (bytesRead > 0);
  } finally {
    closeSync(descriptor);
  }
  return hasher.digest('hex');
}

export function resolveKiwixConfiguration(
  env?: MediaWikiEnvironment,
): KiwixConfiguration {
  const effectiveEnv = env ?? {
    WIKIPATH_KIWIX_ENABLED: process.env['WIKIPATH_KIWIX_ENABLED'],
    WIKIPATH_KIWIX_BASE_URL: process.env['WIKIPATH_KIWIX_BASE_URL'],
    WIKIPATH_KIWIX_BOOK_NAME: process.env['WIKIPATH_KIWIX_BOOK_NAME'],
    WIKIPATH_KIWIX_ZIM_PATH: process.env['WIKIPATH_KIWIX_ZIM_PATH'],
  };
  const bookName =
    effectiveEnv.WIKIPATH_KIWIX_BOOK_NAME?.trim() || DEFAULT_KIWIX_BOOK;
  const baseUrl =
    effectiveEnv.WIKIPATH_KIWIX_BASE_URL?.trim() || 'http://127.0.0.1:8179';
  const zimPath = resolveArticleCachePath(
    effectiveEnv.WIKIPATH_KIWIX_ZIM_PATH || DEFAULT_KIWIX_ZIM,
  );
  const enabled =
    effectiveEnv.WIKIPATH_KIWIX_ENABLED?.trim().toLowerCase() === 'true';
  if (!enabled) {
    return {
      enabled: false,
      available: false,
      bookName,
      baseUrl,
      zimPath,
      snapshotVersion: null,
      unavailableReason: null,
    };
  }
  if (!/^[a-z0-9_-]+$/i.test(bookName)) {
    throw new Error('WIKIPATH_KIWIX_BOOK_NAME contains unsupported characters');
  }
  const parsedBase = new URL(baseUrl);
  if (
    parsedBase.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(parsedBase.hostname) ||
    parsedBase.username ||
    parsedBase.password ||
    parsedBase.pathname !== '/' ||
    parsedBase.search ||
    parsedBase.hash
  ) {
    throw new Error('WIKIPATH_KIWIX_BASE_URL must be a loopback HTTP URL');
  }
  try {
    if (!statSync(zimPath).isFile()) throw new Error('not a file');
    return {
      enabled: true,
      available: true,
      bookName,
      baseUrl,
      zimPath,
      snapshotVersion: `sha256:${sha256File(zimPath)}`,
      unavailableReason: null,
    };
  } catch {
    return {
      enabled: true,
      available: false,
      bookName,
      baseUrl,
      zimPath,
      snapshotVersion: null,
      unavailableReason: 'Configured Kiwix ZIM file is unavailable',
    };
  }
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
