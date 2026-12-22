import type {
  ArticleIdentity,
  ArticleDataSource,
  SearchProfile,
} from '@wikipath/shared';
import { emptySearchProfile } from '@wikipath/shared';
import { performance } from 'node:perf_hooks';
import { parseEnglishWikipediaArticleUrl } from '../services/article-resolver.js';
import type { PersistentArticleCache } from '../services/sqlite-article-cache.js';
import { KiwixPrototypeError } from './kiwix-prototype-provider.js';
import type {
  KiwixPrototypeIdentity,
  KiwixPrototypeProvider,
} from './kiwix-prototype-provider.js';
import { GraphProviderError, throwIfAborted } from './graph-provider.js';
import type {
  ArticleResolution as ProviderArticleResolution,
  GraphObservation,
  GraphProvider,
  ProviderResult,
} from './graph-provider.js';
import type { MediaWikiProvider } from './mediawiki-provider.js';

interface Usage {
  networkRequests: number;
  cacheHits: number;
  profile: SearchProfile;
}

interface LocalIdentityResult {
  identity?: KiwixPrototypeIdentity;
  error?: unknown;
  httpRequests: number;
}

interface LocalIdentityFlight {
  signal: AbortSignal | undefined;
  promise: Promise<LocalIdentityResult>;
}

const NEGATIVE_IDENTITY_CACHE_TTL_MS = 15 * 60 * 1000;

function newUsage(): Usage {
  return {
    networkRequests: 0,
    cacheHits: 0,
    profile: emptySearchProfile(),
  };
}

function addUsage(usage: Usage, result: ProviderResult<unknown>): void {
  usage.networkRequests += result.networkRequests;
  usage.cacheHits += result.cacheHits;
  for (const [key, value] of Object.entries(result.profile ?? {})) {
    usage.profile[key as keyof SearchProfile] += value;
  }
}

function normalizedTitle(title: string): string {
  const normalized = title.replaceAll('_', ' ').replace(/\s+/g, ' ').trim();
  return normalized.length
    ? `${normalized[0]!.toLocaleLowerCase('en-US')}${normalized.slice(1)}`
    : normalized;
}

function referenceKey(reference: string): string {
  return normalizedTitle(
    parseEnglishWikipediaArticleUrl(reference).requestedTitle,
  );
}

function sourcedIdentity(
  identity: ArticleIdentity,
  dataSource: ArticleDataSource,
  snapshotVersion: string | null,
): ArticleIdentity {
  return { ...identity, dataSource, snapshotVersion };
}

function sourceObservation(
  observation: GraphObservation,
  dataSource: ArticleDataSource,
  snapshotVersion: string | null,
): GraphObservation {
  return { ...observation, dataSource, snapshotVersion };
}

class BoundedMemoryCache<T> {
  private readonly entries = new Map<string, { value: T; bytes: number }>();
  private bytes = 0;

  constructor(
    private readonly maxEntries: number,
    private readonly maxBytes: number,
  ) {}

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return structuredClone(entry.value);
  }

  set(key: string, value: T): void {
    const copy = structuredClone(value);
    const bytes = Buffer.byteLength(JSON.stringify(copy), 'utf8');
    if (bytes > this.maxBytes) return;
    this.delete(key);
    this.entries.set(key, { value: copy, bytes });
    this.bytes += bytes;
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) {
      const oldest = this.entries.keys().next().value as string | undefined;
      if (!oldest) break;
      this.delete(oldest);
    }
  }

  private delete(key: string): void {
    const existing = this.entries.get(key);
    if (!existing) return;
    this.bytes -= existing.bytes;
    this.entries.delete(key);
  }
}

function translatedKiwixError(error: unknown): GraphProviderError {
  if (error instanceof GraphProviderError) return error;
  if (!(error instanceof KiwixPrototypeError)) {
    return new GraphProviderError(
      'temporary_failure',
      'The local Kiwix article could not be retrieved',
    );
  }
  if (error.code === 'cancelled') {
    return new GraphProviderError('cancelled', error.message);
  }
  if (error.code === 'invalid_reference') {
    return new GraphProviderError('invalid_reference', error.message);
  }
  return new GraphProviderError(
    error.code === 'missing_article' ? 'missing_article' : 'temporary_failure',
    error.message,
  );
}

export interface KiwixGraphProviderOptions {
  local: KiwixPrototypeProvider;
  baseUrl: string;
  bookName: string;
  snapshotVersion: string;
  live: MediaWikiProvider;
  liveEnabled: boolean;
  persistentCache?: PersistentArticleCache | null;
}

/**
 * Source-aware production adapter. It keeps each article observation owned by
 * one source namespace and delegates every external request to MediaWikiProvider.
 */
export class KiwixGraphProvider implements GraphProvider {
  readonly kind = 'hybrid' as const;
  private readonly local: KiwixPrototypeProvider;
  private readonly localBaseUrl: URL;
  private readonly bookName: string;
  private readonly snapshotVersion: string;
  private readonly live: MediaWikiProvider;
  private readonly liveEnabled: boolean;
  private readonly persistentCache: PersistentArticleCache | null;
  private readonly identities = new BoundedMemoryCache<ArticleIdentity>(
    1_024,
    2_000_000,
  );
  private readonly observations = new BoundedMemoryCache<GraphObservation>(
    32,
    8_000_000,
  );
  private readonly missingIdentities = new Map<string, number>();
  private readonly localIdentityInflight = new Map<
    string,
    LocalIdentityFlight
  >();

  constructor(options: KiwixGraphProviderOptions) {
    this.local = options.local;
    this.localBaseUrl = new URL(options.baseUrl);
    this.bookName = options.bookName;
    this.snapshotVersion = options.snapshotVersion;
    this.live = options.live;
    this.liveEnabled = options.liveEnabled;
    this.persistentCache = options.persistentCache ?? null;
  }

  async resolveArticle(
    reference: string,
    signal?: AbortSignal,
  ): Promise<ProviderResult<ArticleIdentity>> {
    const batch = await this.resolveArticles([reference], signal);
    const resolution = batch.value[0];
    if (!resolution) {
      throw new GraphProviderError(
        'invalid_data',
        'Article identity is missing',
      );
    }
    if (resolution.identity) return { ...batch, value: resolution.identity };
    throw new GraphProviderError(
      resolution.error.code,
      resolution.error.message,
      {
        networkRequests: batch.networkRequests,
        cacheHits: batch.cacheHits,
        ...(batch.profile ? { profile: batch.profile } : {}),
      },
    );
  }

  async resolveArticles(
    references: string[],
    signal?: AbortSignal,
  ): Promise<ProviderResult<ProviderArticleResolution[]>> {
    if (references.length > 50) {
      throw new GraphProviderError(
        'invalid_reference',
        'A title-resolution batch cannot exceed 50 references',
      );
    }
    const usage = newUsage();
    const results = new Array<ProviderArticleResolution>(references.length);
    const pending: Array<{ reference: string; index: number; key: string }> =
      [];

    for (let index = 0; index < references.length; index += 1) {
      throwIfAborted(signal);
      const reference = references[index]!;
      let key: string;
      try {
        key = referenceKey(reference);
      } catch (error) {
        results[index] = {
          identity: null,
          error: {
            code: 'invalid_reference',
            message:
              error instanceof Error ? error.message : 'Invalid article URL',
          },
        };
        continue;
      }
      const memory = this.identities.get(key);
      if (memory) {
        usage.cacheHits += 1;
        usage.profile.identityCacheHits += 1;
        if (memory.dataSource === 'kiwix') usage.profile.kiwixCacheHits += 1;
        results[index] = {
          identity: { ...memory, requestedReference: reference },
        };
        continue;
      }
      const persistent = this.readKiwixIdentity(reference);
      if (persistent) {
        this.rememberIdentity(persistent);
        usage.cacheHits += 1;
        usage.profile.identityCacheHits += 1;
        usage.profile.kiwixCacheHits += 1;
        results[index] = {
          identity: { ...persistent, requestedReference: reference },
        };
        continue;
      }
      pending.push({ reference, index, key });
    }

    // Check the existing Live memory/SQLite cache before reading the local ZIM.
    const localCandidates: typeof pending = [];
    const liveCacheMisses: typeof pending = [];
    for (const item of pending) {
      throwIfAborted(signal);
      const remembered = this.identities.get(item.key);
      if (remembered) {
        usage.cacheHits += 1;
        usage.profile.identityCacheHits += 1;
        results[item.index] = {
          identity: { ...remembered, requestedReference: item.reference },
        };
        continue;
      }
      const cached = this.live.getCachedResolution(item.reference);
      if (!cached) {
        liveCacheMisses.push(item);
        continue;
      }
      addUsage(usage, cached);
      if (cached.value.identity) {
        const identity = sourcedIdentity(
          cached.value.identity,
          'live-wikipedia',
          null,
        );
        this.rememberIdentity(identity);
        results[item.index] = {
          identity: { ...identity, requestedReference: item.reference },
        };
      } else {
        localCandidates.push(item);
      }
    }

    const liveFallback: typeof pending = [];
    for (const item of [...localCandidates, ...liveCacheMisses]) {
      throwIfAborted(signal);
      const remembered = this.identities.get(item.key);
      if (remembered) {
        usage.cacheHits += 1;
        usage.profile.identityCacheHits += 1;
        if (remembered.dataSource === 'kiwix') {
          usage.profile.kiwixCacheHits += 1;
        }
        results[item.index] = {
          identity: { ...remembered, requestedReference: item.reference },
        };
        continue;
      }
      if (this.readMissingIdentity(item.reference, item.key)) {
        usage.cacheHits += 1;
        usage.profile.identityCacheHits += 1;
        usage.profile.kiwixCacheHits += 1;
        liveFallback.push(item);
        continue;
      }
      const startedAt = performance.now();
      const localResult = await this.resolveLocalIdentity(
        item.reference,
        item.key,
        signal,
      );
      throwIfAborted(signal);
      usage.profile.kiwixRequests += localResult.httpRequests;
      usage.profile.kiwixMs += performance.now() - startedAt;
      if (localResult.identity) {
        const article = localResult.identity;
        const identity = this.identityFromLocal(article, item.reference);
        this.rememberIdentity(identity);
        this.writeKiwixIdentity(identity);
        results[item.index] = { identity };
      } else {
        const error = localResult.error;
        if (
          error instanceof KiwixPrototypeError &&
          error.code === 'cancelled'
        ) {
          throw translatedKiwixError(error);
        }
        if (
          error instanceof KiwixPrototypeError &&
          error.code === 'missing_article'
        ) {
          this.rememberMissingIdentity(item.reference, item.key);
        }
        liveFallback.push(item);
      }
    }

    const fallbackGroups = new Map<string, typeof pending>();
    for (const item of liveFallback) {
      const group = fallbackGroups.get(item.key) ?? [];
      group.push(item);
      fallbackGroups.set(item.key, group);
    }
    const uniqueLiveFallback = [...fallbackGroups.values()].map(
      (group) => group[0]!,
    );

    if (uniqueLiveFallback.length > 0 && this.liveEnabled) {
      let live: ProviderResult<ProviderArticleResolution[]>;
      try {
        live = await this.live.resolveArticles(
          uniqueLiveFallback.map((item) => item.reference),
          signal,
        );
      } catch (error) {
        throw this.withAccumulatedUsage(error, usage);
      }
      addUsage(usage, live);
      for (let index = 0; index < uniqueLiveFallback.length; index += 1) {
        const item = uniqueLiveFallback[index]!;
        const result = live.value[index]!;
        for (const member of fallbackGroups.get(item.key) ?? [item]) {
          if (result.identity) {
            const identity = sourcedIdentity(
              result.identity,
              'live-wikipedia',
              null,
            );
            this.rememberIdentity(identity);
            results[member.index] = {
              identity: { ...identity, requestedReference: member.reference },
            };
          } else {
            results[member.index] = result;
          }
        }
      }
    } else {
      for (const group of fallbackGroups.values()) {
        for (const item of group) {
          results[item.index] = {
            identity: null,
            error: {
              code: 'temporary_failure',
              message:
                'The article is not available in the local Kiwix archive and Live Wikipedia is disabled',
            },
          };
        }
      }
    }
    return { value: results, ...usage };
  }

  private resolveLocalIdentity(
    reference: string,
    key: string,
    signal?: AbortSignal,
  ): Promise<LocalIdentityResult> {
    const existing = this.localIdentityInflight.get(key);
    if (existing && existing.signal === signal) {
      return existing.promise.then((result) => ({
        ...result,
        httpRequests: 0,
      }));
    }
    const flight: LocalIdentityFlight = {
      signal,
      promise: this.local
        .resolveArticle(reference, signal)
        .then((identity) => ({ identity, httpRequests: identity.httpRequests }))
        .catch((error: unknown) => ({
          error,
          httpRequests:
            error instanceof KiwixPrototypeError ? error.httpRequests : 0,
        }))
        .finally(() => {
          if (this.localIdentityInflight.get(key) === flight) {
            this.localIdentityInflight.delete(key);
          }
        }),
    };
    this.localIdentityInflight.set(key, flight);
    return flight.promise;
  }

  private readMissingIdentity(reference: string, key: string): boolean {
    const expiresAt = this.missingIdentities.get(key);
    if (expiresAt !== undefined) {
      if (expiresAt > Date.now()) return true;
      this.missingIdentities.delete(key);
    }
    if (!this.persistentCache) return false;
    try {
      if (!this.persistentCache.getMissingIdentity(reference)) return false;
      this.rememberMissingIdentity(reference, key, false);
      return true;
    } catch {
      this.persistentCache.recordFailure();
      return false;
    }
  }

  private rememberMissingIdentity(
    reference: string,
    key: string,
    persist = true,
  ): void {
    this.missingIdentities.delete(key);
    this.missingIdentities.set(
      key,
      Date.now() + NEGATIVE_IDENTITY_CACHE_TTL_MS,
    );
    while (this.missingIdentities.size > 2_048) {
      const oldest = this.missingIdentities.keys().next().value as
        string | undefined;
      if (!oldest) break;
      this.missingIdentities.delete(oldest);
    }
    if (!persist || !this.persistentCache) return;
    try {
      this.persistentCache.putMissingIdentity(reference);
    } catch {
      this.persistentCache.recordFailure();
    }
  }

  async getOutgoingOptions(
    article: ArticleIdentity,
    signal?: AbortSignal,
  ): Promise<ProviderResult<GraphObservation>> {
    throwIfAborted(signal);
    const usage = newUsage();
    if (article.dataSource !== 'kiwix') {
      const live = await this.live.getOutgoingOptions(article, signal);
      addUsage(usage, live);
      return {
        value: sourceObservation(live.value, 'live-wikipedia', null),
        ...usage,
      };
    }

    const memory = this.observations.get(article.pageId);
    if (memory) {
      usage.cacheHits += 1;
      usage.profile.extractedLinksCacheHits += 1;
      usage.profile.kiwixCacheHits += 1;
      return {
        value: { ...memory, providerKind: 'cached' },
        ...usage,
      };
    }
    const persistent = this.readKiwixObservation(article.pageId);
    if (persistent) {
      this.observations.set(article.pageId, persistent);
      usage.cacheHits += 1;
      usage.profile.extractedLinksCacheHits += 1;
      usage.profile.kiwixCacheHits += 1;
      return { value: persistent, ...usage };
    }

    const liveCachedIdentity = this.live.getCachedResolution(
      article.canonicalUrl,
    );
    if (liveCachedIdentity?.value.identity) {
      addUsage(usage, liveCachedIdentity);
      const cachedObservation = this.live.getCachedObservation(
        liveCachedIdentity.value.identity,
      );
      if (cachedObservation) {
        addUsage(usage, cachedObservation);
        return {
          value: sourceObservation(
            this.remapSource(cachedObservation.value, article.pageId),
            'live-wikipedia',
            null,
          ),
          ...usage,
        };
      }
    }

    const startedAt = performance.now();
    try {
      const local = await this.local.getArticle(article.canonicalUrl, signal);
      const resolvedIdentity = this.identityFromLocal(
        local,
        article.canonicalUrl,
      );
      if (resolvedIdentity.pageId !== article.pageId) {
        throw new KiwixPrototypeError(
          'invalid_data',
          'The local Kiwix page no longer matches its recorded snapshot identity',
          local.httpRequests,
        );
      }
      const observation = this.localObservation(article.pageId, local);
      if (observation.extractionState !== 'complete') {
        throw new KiwixPrototypeError(
          'invalid_data',
          'Kiwix link extraction was incomplete; trying Live Wikipedia',
          local.httpRequests,
        );
      }
      this.rememberObservation(article, local);
      const cached = this.observations.get(article.pageId)!;
      this.writeKiwixObservation(article, cached);
      usage.profile.kiwixRequests += local.httpRequests;
      usage.profile.kiwixMs += performance.now() - startedAt;
      return { value: cached, ...usage };
    } catch (error) {
      if (error instanceof KiwixPrototypeError) {
        usage.profile.kiwixRequests += error.httpRequests;
      }
      usage.profile.kiwixMs += performance.now() - startedAt;
      if (error instanceof KiwixPrototypeError && error.code === 'cancelled') {
        throw translatedKiwixError(error);
      }
      if (!this.liveEnabled) {
        throw new GraphProviderError(
          'temporary_failure',
          'The local Kiwix article is unavailable and Live Wikipedia is disabled',
          { profile: usage.profile },
        );
      }
      try {
        const identity = await this.live.resolveArticle(
          article.canonicalUrl,
          signal,
        );
        addUsage(usage, identity);
        const observation = await this.live.getOutgoingOptions(
          identity.value,
          signal,
        );
        addUsage(usage, observation);
        return {
          value: sourceObservation(
            this.remapSource(observation.value, article.pageId),
            'live-wikipedia',
            null,
          ),
          ...usage,
        };
      } catch (fallbackError) {
        throw this.withAccumulatedUsage(fallbackError, usage);
      }
    }
  }

  private identityFromLocal(
    article: KiwixPrototypeIdentity,
    requestedReference: string,
  ): ArticleIdentity {
    return {
      pageId: `kiwix:${this.snapshotVersion.slice(7, 23)}:${encodeURIComponent(article.contentPath)}`,
      title: article.canonicalTitle,
      canonicalUrl: article.articleUrl,
      namespace: 0,
      requestedReference,
      redirectChain: article.redirectChain,
      dataSource: 'kiwix',
      snapshotVersion: this.snapshotVersion,
    };
  }

  private localObservation(
    pageId: string,
    article: Awaited<ReturnType<KiwixPrototypeProvider['getArticle']>>,
  ): GraphObservation {
    return {
      providerKind: 'live',
      options: article.options.map((option) => {
        let targetReference = option.targetReference;
        try {
          const target = new URL(option.targetReference);
          const localPrefix = `/content/${this.bookName}/`;
          if (
            target.origin === this.localBaseUrl.origin &&
            target.pathname.startsWith(localPrefix)
          ) {
            const title = decodeURIComponent(
              target.pathname.slice(localPrefix.length),
            ).replaceAll('_', ' ');
            targetReference = `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
          }
        } catch {
          // The extractor already classifies malformed hrefs as ineligible.
        }
        return {
          ...option,
          optionId: `${pageId}:${option.orderIndex}`,
          sourceId: pageId,
          targetReference,
        };
      }),
      extractionState: article.extractionState,
      outgoingOptionCount: article.outgoingOptionCount,
      revisionId: null,
      retrievedAt: article.retrievedAt,
      dataSource: 'kiwix',
      snapshotVersion: this.snapshotVersion,
    };
  }

  private rememberObservation(
    identity: ArticleIdentity,
    article: Awaited<ReturnType<KiwixPrototypeProvider['getArticle']>>,
  ): void {
    this.observations.set(
      identity.pageId,
      this.localObservation(identity.pageId, article),
    );
  }

  private remapSource(
    observation: GraphObservation,
    sourceId: string,
  ): GraphObservation {
    return {
      ...observation,
      options: observation.options.map((option) => ({
        ...option,
        optionId: `${sourceId}:${option.orderIndex}`,
        sourceId,
      })),
    };
  }

  private rememberIdentity(identity: ArticleIdentity): void {
    this.identities.set(referenceKey(identity.canonicalUrl), identity);
    this.identities.set(referenceKey(identity.requestedReference), identity);
    this.identities.set(normalizedTitle(identity.title), identity);
    for (const title of identity.redirectChain) {
      this.identities.set(normalizedTitle(title), identity);
    }
  }

  private readKiwixIdentity(reference: string): ArticleIdentity | undefined {
    if (!this.persistentCache) return undefined;
    try {
      const cached = this.persistentCache.getIdentity(reference);
      return cached
        ? sourcedIdentity(cached, 'kiwix', this.snapshotVersion)
        : undefined;
    } catch {
      this.persistentCache.recordFailure();
      return undefined;
    }
  }

  private writeKiwixIdentity(identity: ArticleIdentity): void {
    try {
      this.persistentCache?.putIdentity(identity, new Date().toISOString());
    } catch {
      this.persistentCache?.recordFailure();
    }
  }

  private readKiwixObservation(pageId: string): GraphObservation | undefined {
    if (!this.persistentCache) return undefined;
    try {
      const cached = this.persistentCache.getObservation(pageId);
      return cached
        ? sourceObservation(cached, 'kiwix', this.snapshotVersion)
        : undefined;
    } catch {
      this.persistentCache.recordFailure();
      return undefined;
    }
  }

  private writeKiwixObservation(
    identity: ArticleIdentity,
    observation: GraphObservation,
  ): void {
    try {
      this.persistentCache?.putObservation(identity, observation);
    } catch {
      this.persistentCache?.recordFailure();
    }
  }

  private withAccumulatedUsage(error: unknown, usage: Usage): Error {
    if (!(error instanceof GraphProviderError)) {
      return error instanceof Error
        ? error
        : new Error('Article source fallback failed');
    }
    const profile = { ...usage.profile };
    for (const [key, value] of Object.entries(error.profile)) {
      profile[key as keyof SearchProfile] += value;
    }
    return new GraphProviderError(error.code, error.message, {
      networkRequests: usage.networkRequests + error.networkRequests,
      cacheHits: usage.cacheHits + error.cacheHits,
      profile,
    });
  }
}
