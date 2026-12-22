import { randomUUID } from 'node:crypto';
import {
  emptySearchProfile,
  type ArticleIdentity,
  type SearchProfile,
} from '@wikipath/shared';
import { z } from 'zod';
import {
  ArticleResolver,
  parseEnglishWikipediaArticleUrl,
} from '../services/article-resolver.js';
import { extractArticleLinks } from '../services/article-link-extractor.js';
import {
  mediaWikiRequestScheduler,
  type WikipediaRequestScheduler,
} from '../services/wikipedia-request-scheduler.js';
import type { PersistentArticleCache } from '../services/sqlite-article-cache.js';
import {
  GraphProviderError,
  type ArticleResolution,
  type GraphObservation,
  type GraphProvider,
  type ProviderResult,
} from './graph-provider.js';

const ParseResponseSchema = z
  .object({
    parse: z
      .object({
        pageid: z.number().int().positive(),
        title: z.string().min(1),
        revid: z.number().int().positive().optional(),
        text: z.string(),
      })
      .optional(),
    error: z
      .object({ code: z.string(), info: z.string().optional() })
      .optional(),
  })
  .passthrough();

export interface MediaWikiProviderOptions {
  runId?: string;
  scheduler?: WikipediaRequestScheduler;
  persistentCache?: PersistentArticleCache | null;
  now?: () => Date;
}

interface OperationUsage {
  networkRequests: number;
  cacheHits: number;
  profile: SearchProfile;
}

interface CacheEntry<T> {
  value: T;
  bytes: number;
  expiresAt: number;
}

class BoundedLru<T> {
  private readonly entries = new Map<string, CacheEntry<T>>();
  private bytes = 0;

  constructor(
    private readonly maxEntries: number,
    private readonly maxBytes: number,
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return structuredClone(entry.value);
  }

  set(key: string, value: T): void {
    const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
    if (bytes > this.maxBytes) return;
    this.delete(key);
    this.entries.set(key, {
      value: structuredClone(value),
      bytes,
      expiresAt: this.now() + this.ttlMs,
    });
    this.bytes += bytes;
    while (this.entries.size > this.maxEntries || this.bytes > this.maxBytes) {
      const oldest = this.entries.keys().next().value as string | undefined;
      if (!oldest) break;
      this.delete(oldest);
    }
  }

  private delete(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.bytes -= entry.bytes;
    this.entries.delete(key);
  }
}

interface ProviderCaches {
  identities: BoundedLru<ArticleResolution>;
  observations: BoundedLru<GraphObservation>;
}

const cachesByScheduler = new WeakMap<
  WikipediaRequestScheduler,
  ProviderCaches
>();

function cachesFor(scheduler: WikipediaRequestScheduler): ProviderCaches {
  let caches = cachesByScheduler.get(scheduler);
  if (!caches) {
    caches = {
      identities: new BoundedLru<ArticleResolution>(
        1_024,
        2_000_000,
        5 * 60_000,
      ),
      observations: new BoundedLru<GraphObservation>(32, 8_000_000, 5 * 60_000),
    };
    cachesByScheduler.set(scheduler, caches);
  }
  return caches;
}

function apiUrl(params: Record<string, string>): string {
  const url = new URL('https://en.wikipedia.org/w/api.php');
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.href;
}

function identityKey(reference: string): string {
  const title = parseEnglishWikipediaArticleUrl(reference).requestedTitle;
  return title.length
    ? `${title[0]!.toLocaleLowerCase('en-US')}${title.slice(1)}`
    : title;
}

function withRequestedReference(
  resolution: ArticleResolution,
  reference: string,
): ArticleResolution {
  return resolution.identity
    ? {
        identity: {
          ...resolution.identity,
          requestedReference: reference,
          dataSource: 'live-wikipedia',
          snapshotVersion: null,
        },
      }
    : structuredClone(resolution);
}

export class MediaWikiProvider implements GraphProvider {
  readonly kind = 'live' as const;
  private readonly runId: string;
  private readonly scheduler: WikipediaRequestScheduler;
  private readonly now: () => Date;
  private readonly resolver: ArticleResolver;
  private readonly caches: ProviderCaches;
  private readonly persistentCache: PersistentArticleCache | null;
  private lastResolutionRetrievedAt: string | null = null;
  private usage: OperationUsage = {
    networkRequests: 0,
    cacheHits: 0,
    profile: emptySearchProfile(),
  };

  constructor(options: MediaWikiProviderOptions = {}) {
    this.runId = options.runId ?? randomUUID();
    this.scheduler = options.scheduler ?? mediaWikiRequestScheduler;
    this.caches = cachesFor(this.scheduler);
    this.persistentCache = options.persistentCache ?? null;
    this.now = options.now ?? (() => new Date());
    this.resolver = new ArticleResolver(async (input, init) => {
      const scheduled = await this.scheduledFetch(String(input), init ?? {});
      this.lastResolutionRetrievedAt = scheduled.retrievedAt;
      return scheduled.response;
    });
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
        'Wikipedia did not return a page identity',
        {
          networkRequests: batch.networkRequests,
          cacheHits: batch.cacheHits,
          profile: batch.profile ?? emptySearchProfile(),
        },
      );
    }
    if (resolution.identity) return { ...batch, value: resolution.identity };
    throw new GraphProviderError(
      resolution.error.code,
      resolution.error.message,
      {
        networkRequests: batch.networkRequests,
        cacheHits: batch.cacheHits,
        profile: batch.profile ?? emptySearchProfile(),
      },
    );
  }

  async resolveArticles(
    references: string[],
    signal?: AbortSignal,
  ): Promise<ProviderResult<ArticleResolution[]>> {
    this.resetUsage();
    const startedAt = performance.now();
    try {
      if (references.length > 50) {
        throw new GraphProviderError(
          'invalid_reference',
          'A MediaWiki title-resolution batch cannot exceed 50 references',
        );
      }
      const result = new Array<ArticleResolution>(references.length);
      const pendingByKey = new Map<
        string,
        Array<{ reference: string; index: number }>
      >();
      for (let index = 0; index < references.length; index += 1) {
        const reference = references[index]!;
        const key = identityKey(reference);
        const cached = this.caches.identities.get(key);
        if (cached) {
          result[index] = withRequestedReference(cached, reference);
          this.usage.cacheHits += 1;
          this.usage.profile.identityCacheHits += 1;
          continue;
        }
        const persistent = this.readPersistentIdentity(reference);
        if (persistent) {
          const resolution: ArticleResolution = { identity: persistent };
          this.caches.identities.set(key, resolution);
          result[index] = withRequestedReference(resolution, reference);
          this.usage.cacheHits += 1;
          this.usage.profile.identityCacheHits += 1;
          continue;
        }
        const duplicates = pendingByKey.get(key);
        if (duplicates) {
          duplicates.push({ reference, index });
          this.usage.cacheHits += 1;
          this.usage.profile.identityCacheHits += 1;
        } else {
          pendingByKey.set(key, [{ reference, index }]);
        }
      }

      const pendingEntries = [...pendingByKey.entries()];
      if (pendingEntries.length > 0) {
        const referencesToResolve = pendingEntries.map(
          ([, aliases]) => aliases[0]!.reference,
        );
        this.lastResolutionRetrievedAt = null;
        const resolved = await this.resolver.resolveMany(
          referencesToResolve,
          signal,
        );
        const resolvedAt = this.lastResolutionRetrievedAt;
        for (let index = 0; index < pendingEntries.length; index += 1) {
          const [key, aliases] = pendingEntries[index]!;
          const item = resolved[index]!;
          const resolution: ArticleResolution =
            'identity' in item
              ? { identity: item.identity }
              : {
                  identity: null,
                  error: {
                    code: item.error.code,
                    message: item.error.message,
                  },
                };
          this.caches.identities.set(key, resolution);
          if (resolution.identity) {
            this.writePersistentIdentity(
              resolution.identity,
              resolvedAt ?? this.now().toISOString(),
            );
          }
          for (const alias of aliases) {
            result[alias.index] = withRequestedReference(
              resolution,
              alias.reference,
            );
          }
        }
      }
      this.usage.profile.resolutionMs += performance.now() - startedAt;
      return { value: result, ...this.usage };
    } catch (error) {
      this.usage.profile.resolutionMs += performance.now() - startedAt;
      throw this.withUsage(error);
    }
  }

  /** Reads only the existing Live Wikipedia memory/SQLite identity caches. */
  getCachedResolution(
    reference: string,
  ): ProviderResult<ArticleResolution> | null {
    this.resetUsage();
    const key = identityKey(reference);
    const cached = this.caches.identities.get(key);
    if (cached) {
      this.usage.cacheHits += 1;
      this.usage.profile.identityCacheHits += 1;
      return {
        value: withRequestedReference(cached, reference),
        ...this.usage,
      };
    }
    const persistent = this.readPersistentIdentity(reference);
    if (!persistent) return null;
    const resolution: ArticleResolution = { identity: persistent };
    this.caches.identities.set(key, resolution);
    this.usage.cacheHits += 1;
    this.usage.profile.identityCacheHits += 1;
    return {
      value: withRequestedReference(resolution, reference),
      ...this.usage,
    };
  }

  /** Reads only the existing Live Wikipedia memory/SQLite link caches. */
  getCachedObservation(
    article: ArticleIdentity,
  ): ProviderResult<GraphObservation> | null {
    this.resetUsage();
    const cached = this.caches.observations.get(article.pageId);
    if (cached) {
      this.usage.cacheHits += 1;
      this.usage.profile.extractedLinksCacheHits += 1;
      return {
        value: {
          ...cached,
          providerKind: 'cached',
          dataSource: 'live-wikipedia',
          snapshotVersion: null,
        },
        ...this.usage,
      };
    }
    const persistent = this.readPersistentObservation(article.pageId);
    if (!persistent) return null;
    this.caches.observations.set(article.pageId, persistent);
    this.usage.cacheHits += 1;
    this.usage.profile.extractedLinksCacheHits += 1;
    return {
      value: {
        ...persistent,
        dataSource: 'live-wikipedia',
        snapshotVersion: null,
      },
      ...this.usage,
    };
  }

  async getOutgoingOptions(
    article: ArticleIdentity,
    signal?: AbortSignal,
  ): Promise<ProviderResult<GraphObservation>> {
    this.resetUsage();
    const cached = this.caches.observations.get(article.pageId);
    if (cached) {
      this.usage.cacheHits += 1;
      this.usage.profile.extractedLinksCacheHits += 1;
      return {
        value: {
          ...cached,
          providerKind: 'cached',
          dataSource: 'live-wikipedia',
          snapshotVersion: null,
        },
        ...this.usage,
      };
    }

    const persistent = this.readPersistentObservation(article.pageId);
    if (persistent) {
      this.caches.observations.set(article.pageId, persistent);
      this.usage.cacheHits += 1;
      this.usage.profile.extractedLinksCacheHits += 1;
      return { value: persistent, ...this.usage };
    }

    const url = apiUrl({
      action: 'parse',
      pageid: article.pageId,
      prop: 'text',
      disabletoc: '1',
      format: 'json',
      formatversion: '2',
    });

    try {
      const scheduled = await this.scheduledFetch(
        url,
        signal ? { signal } : {},
      );
      const response = scheduled.response;
      if (!response.ok) {
        throw new GraphProviderError(
          response.status === 429 || response.status >= 500
            ? 'temporary_failure'
            : 'invalid_data',
          `Wikipedia article retrieval returned HTTP ${response.status}`,
        );
      }
      const parsingStartedAt = performance.now();
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new GraphProviderError(
          'invalid_data',
          'Wikipedia article retrieval returned invalid JSON',
        );
      }
      const parsed = ParseResponseSchema.safeParse(payload);
      if (!parsed.success) {
        throw new GraphProviderError(
          'invalid_data',
          'Wikipedia article retrieval returned an unexpected response',
        );
      }
      if (parsed.data.error) {
        const code = parsed.data.error.code;
        throw new GraphProviderError(
          /maxlag|ratelimit|readonly|internal_api|timeout|http/i.test(code)
            ? 'temporary_failure'
            : 'invalid_data',
          parsed.data.error.info ?? `Wikipedia API error: ${code}`,
        );
      }

      const page = parsed.data.parse;
      if (!page || String(page.pageid) !== article.pageId) {
        throw new GraphProviderError(
          'invalid_data',
          'Wikipedia did not return rendered content for the resolved article',
        );
      }

      const extracted = extractArticleLinks({
        html: page.text,
        sourcePageId: article.pageId,
        sourceTitle: article.title,
        sourceUrl: article.canonicalUrl,
        ...(page.revid !== undefined ? { revisionId: page.revid } : {}),
        retrievedAt: scheduled.retrievedAt,
      });
      this.usage.profile.parsingMs += performance.now() - parsingStartedAt;
      const observation: GraphObservation = {
        providerKind: this.usage.cacheHits > 0 ? 'cached' : 'live',
        options: extracted.options,
        extractionState: extracted.extractionState,
        outgoingOptionCount: extracted.outgoingOptionCount,
        revisionId: extracted.revisionId,
        retrievedAt: extracted.retrievedAt,
        dataSource: 'live-wikipedia',
        snapshotVersion: null,
      };
      this.caches.observations.set(article.pageId, observation);
      this.writePersistentObservation(article, observation);
      return { value: observation, ...this.usage };
    } catch (error) {
      throw this.withUsage(error);
    }
  }

  private readPersistentIdentity(
    reference: string,
  ): ArticleIdentity | undefined {
    if (!this.persistentCache) return undefined;
    try {
      return this.persistentCache.getIdentity(reference);
    } catch {
      this.recordPersistentFailure();
      return undefined;
    }
  }

  private writePersistentIdentity(
    identity: ArticleIdentity,
    resolvedAt: string,
  ): void {
    if (!this.persistentCache) return;
    try {
      this.persistentCache.putIdentity(identity, resolvedAt);
    } catch {
      this.recordPersistentFailure();
    }
  }

  private readPersistentObservation(
    pageId: string,
  ): GraphObservation | undefined {
    if (!this.persistentCache) return undefined;
    try {
      return this.persistentCache.getObservation(pageId);
    } catch {
      this.recordPersistentFailure();
      return undefined;
    }
  }

  private writePersistentObservation(
    article: ArticleIdentity,
    observation: GraphObservation,
  ): void {
    if (!this.persistentCache) return;
    try {
      this.persistentCache.putObservation(article, observation);
    } catch {
      this.recordPersistentFailure();
    }
  }

  private recordPersistentFailure(): void {
    try {
      this.persistentCache?.recordFailure();
    } catch {
      // A broken cache must never fail a Wikipedia traversal.
    }
  }

  private async scheduledFetch(
    url: string,
    init: RequestInit,
  ): Promise<Awaited<ReturnType<WikipediaRequestScheduler['request']>>> {
    try {
      const result = await this.scheduler.request(
        this.runId,
        url,
        init,
        init.signal ?? undefined,
      );
      this.usage.networkRequests += result.networkRequests;
      this.usage.cacheHits += result.cacheHits;
      this.usage.profile.schedulerWaitMs += result.schedulerWaitMs;
      this.usage.profile.networkMs += result.networkMs;
      return result;
    } catch (error) {
      if (error instanceof GraphProviderError) {
        this.usage.networkRequests += error.networkRequests;
        this.usage.cacheHits += error.cacheHits;
        this.usage.profile.schedulerWaitMs +=
          error.profile.schedulerWaitMs ?? 0;
        this.usage.profile.networkMs += error.profile.networkMs ?? 0;
      }
      throw error;
    }
  }

  private withUsage(error: unknown): GraphProviderError {
    if (error instanceof GraphProviderError) {
      return new GraphProviderError(error.code, error.message, {
        networkRequests: this.usage.networkRequests,
        cacheHits: this.usage.cacheHits,
        profile: this.usage.profile,
      });
    }
    return new GraphProviderError(
      'invalid_data',
      'Wikipedia provider could not process the response',
      {
        networkRequests: this.usage.networkRequests,
        cacheHits: this.usage.cacheHits,
        profile: this.usage.profile,
      },
    );
  }

  private resetUsage(): void {
    this.usage = {
      networkRequests: 0,
      cacheHits: 0,
      profile: emptySearchProfile(),
    };
  }
}
