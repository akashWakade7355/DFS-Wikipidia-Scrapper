import { randomUUID } from 'node:crypto';
import {
  DEFAULT_ARTICLE_BUDGET,
  SearchInputSchema,
  SearchMetricsSchema,
  emptySearchProfile,
  type OperationalLimits,
  type SearchInput,
  type SearchJob,
  type TraversalEvent,
} from '@wikipath/shared';
import { runDepthFirstSearch, type DfsResult } from '../algorithms/dfs.js';
import { MediaWikiProvider } from '../providers/mediawiki-provider.js';
import type { GraphProvider } from '../providers/graph-provider.js';
import {
  InMemoryRunStore,
  RunStoreError,
  type StoredRunSnapshot,
  type StoredPathSummary,
} from './in-memory-run-store.js';
import {
  createConfiguredMediaWikiScheduler,
  resolveMediaWikiConfiguration,
} from './wikipedia-config.js';
import {
  SqliteArticleCache,
  type ArticleCacheStats,
  type PersistentArticleCache,
} from './sqlite-article-cache.js';

export type SearchManagerErrorCode =
  'invalid_input' | 'active_job_exists' | 'provider_unavailable';

export class SearchManagerError extends Error {
  constructor(
    readonly code: SearchManagerErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'SearchManagerError';
  }
}

export interface SearchManagerOptions {
  store?: InMemoryRunStore;
  liveEnabled?: boolean;
  liveSettingsStatus?: 'validated' | 'provisional_unvalidated';
  createProvider?: (runId: string) => GraphProvider;
  maxSubscribersPerJob?: number;
  now?: () => Date;
  persistentCache?: PersistentArticleCache | null;
}

export interface SearchRunHandle {
  job: SearchJob;
  completion: Promise<DfsResult>;
}

type EventListener = (event: TraversalEvent) => void;

interface ActiveRun {
  ownerId: string;
  controller: AbortController;
  completion: Promise<DfsResult>;
}

export class SearchManager {
  readonly store: InMemoryRunStore;
  private readonly liveEnabled: boolean;
  private readonly liveSettingsStatus: 'validated' | 'provisional_unvalidated';
  private readonly liveOperationalLimits: OperationalLimits;
  private readonly createProvider: (runId: string) => GraphProvider;
  private readonly persistentCache: PersistentArticleCache | null;
  private readonly maxSubscribersPerJob: number;
  private readonly now: () => Date;
  private readonly activeRuns = new Map<string, ActiveRun>();
  private readonly listeners = new Map<string, Set<EventListener>>();
  private activeLiveJobId: string | null = null;

  constructor(options: SearchManagerOptions = {}) {
    this.store = options.store ?? new InMemoryRunStore();
    const liveConfiguration = resolveMediaWikiConfiguration();
    this.liveEnabled = options.liveEnabled ?? liveConfiguration.liveEnabled;
    this.liveOperationalLimits = liveConfiguration.limits;
    this.liveSettingsStatus =
      options.liveSettingsStatus ??
      (this.liveEnabled ? 'validated' : 'provisional_unvalidated');
    this.maxSubscribersPerJob = options.maxSubscribersPerJob ?? 20;
    this.now = options.now ?? (() => new Date());
    const liveScheduler = createConfiguredMediaWikiScheduler();
    let persistentCache = options.persistentCache ?? null;
    if (
      options.persistentCache === undefined &&
      this.liveEnabled &&
      options.createProvider === undefined
    ) {
      try {
        persistentCache = new SqliteArticleCache({
          databasePath: liveConfiguration.articleCachePath,
          maxBytes: liveConfiguration.articleCacheMaxBytes,
          ttlMs: liveConfiguration.articleCacheTtlMs,
        });
      } catch {
        process.stderr.write(
          'Warning: persistent article cache is unavailable; continuing with bounded in-memory caching.\n',
        );
      }
    }
    this.persistentCache = persistentCache;
    this.createProvider =
      options.createProvider ??
      ((runId) =>
        new MediaWikiProvider({
          runId,
          scheduler: liveScheduler,
          persistentCache: this.persistentCache,
        }));
  }

  start(inputValue: unknown, ownerId: string): SearchRunHandle {
    const parsedInput = SearchInputSchema.safeParse(inputValue);
    if (!parsedInput.success) {
      throw new SearchManagerError(
        'invalid_input',
        'Both source and destination must be valid English Wikipedia article URLs',
        parsedInput.error.issues,
      );
    }
    if (!this.liveEnabled) {
      throw new SearchManagerError(
        'provider_unavailable',
        'Live Wikipedia access is disabled until an operator contact and explicit configuration are supplied',
      );
    }
    if (this.activeLiveJobId) {
      throw new SearchManagerError(
        'active_job_exists',
        'Another live Wikipedia run is already active',
      );
    }

    const input = parsedInput.data;
    const runId = randomUUID();
    const providerInstance = this.createProvider(runId);
    const createdAt = this.now().toISOString();
    const job: SearchJob = {
      jobId: runId,
      source: null,
      target: null,
      requestedArticleBudget: input.maxArticles ?? DEFAULT_ARTICLE_BUDGET,
      operationalLimits: this.liveOperationalLimits,
      providerKind: providerInstance.kind,
      settingsStatus:
        providerInstance.kind === 'live'
          ? this.liveSettingsStatus
          : 'not_applicable',
      state: 'validating',
      createdAt,
      updatedAt: createdAt,
      terminalReason: null,
      profile: emptySearchProfile(),
      metrics: SearchMetricsSchema.parse({
        uniqueVisits: 0,
        linksExamined: 0,
        optionsExtracted: 0,
        normalBacktracks: 0,
        failedBranchReturns: 0,
        retrievalFailures: 0,
        networkRequests: 0,
        cacheHits: 0,
        currentDepth: null,
        maximumDepth: 0,
        elapsedMs: 0,
      }),
      rootId: null,
      resultAvailable: false,
    };

    this.store.create(job, ownerId);
    const controller = new AbortController();
    this.activeLiveJobId = runId;
    const completion = Promise.resolve()
      .then(() =>
        this.execute(runId, ownerId, input, providerInstance, controller),
      )
      .finally(() => {
        this.activeRuns.delete(runId);
        if (this.activeLiveJobId === runId) this.activeLiveJobId = null;
        this.listeners.delete(runId);
      });
    this.activeRuns.set(runId, { ownerId, controller, completion });
    return { job: structuredClone(job), completion };
  }

  getProviderConfiguration(): {
    liveEnabled: boolean;
    liveOperationalLimits: OperationalLimits;
  } {
    return {
      liveEnabled: this.liveEnabled,
      liveOperationalLimits: this.liveOperationalLimits,
    };
  }

  getArticleCacheStats(): ArticleCacheStats | null {
    if (!this.persistentCache) return null;
    try {
      return this.persistentCache.getStats();
    } catch {
      return null;
    }
  }

  async close(): Promise<void> {
    const activeRuns = [...this.activeRuns.values()];
    for (const active of activeRuns) {
      if (!active.controller.signal.aborted) {
        active.controller.abort('server_shutdown');
      }
    }
    await Promise.allSettled(activeRuns.map((active) => active.completion));
    this.persistentCache?.close();
  }

  get(jobId: string, ownerId: string): StoredRunSnapshot {
    return this.store.get(jobId, ownerId);
  }

  getJob(jobId: string, ownerId: string): SearchJob {
    return this.store.getJob(jobId, ownerId);
  }

  getPathSummary(jobId: string, ownerId: string): StoredPathSummary | null {
    return this.store.getPathSummary(jobId, ownerId);
  }

  cancel(jobId: string, ownerId: string): boolean {
    this.store.getJob(jobId, ownerId);
    const active = this.activeRuns.get(jobId);
    if (!active) return false;
    if (active.ownerId !== ownerId) {
      throw new RunStoreError(
        'forbidden',
        'The run belongs to another session',
      );
    }
    if (!active.controller.signal.aborted) {
      active.controller.abort('user_cancelled');
    }
    return true;
  }

  subscribe(
    jobId: string,
    ownerId: string,
    listener: EventListener,
  ): () => void {
    this.store.getJob(jobId, ownerId);
    let jobListeners = this.listeners.get(jobId);
    if (!jobListeners) {
      jobListeners = new Set();
      this.listeners.set(jobId, jobListeners);
    }
    if (jobListeners.size >= this.maxSubscribersPerJob) {
      throw new SearchManagerError(
        'provider_unavailable',
        'The run has reached its active progress subscriber limit',
      );
    }
    jobListeners.add(listener);
    return () => {
      jobListeners?.delete(listener);
      if (jobListeners?.size === 0) this.listeners.delete(jobId);
    };
  }

  private async execute(
    runId: string,
    ownerId: string,
    input: SearchInput,
    providerInstance: GraphProvider,
    controller: AbortController,
  ): Promise<DfsResult> {
    const result = await runDepthFirstSearch(providerInstance, input, {
      jobId: runId,
      signal: controller.signal,
      maxDurationMs: this.liveOperationalLimits.maxRunDurationMs,
      onEvent: (event) => {
        const accepted = this.store.appendEvent(runId, ownerId, event);
        if (accepted) this.publish(runId, event);
        return accepted;
      },
    });

    try {
      this.store.saveResult(runId, ownerId, result);
    } catch (error) {
      if (
        !(error instanceof RunStoreError) ||
        error.code !== 'resource_limit'
      ) {
        throw error;
      }
      const reason = result.reason
        ? `${result.reason}; partial final data exceeded the in-memory storage limit`
        : 'Partial final data exceeded the in-memory storage limit';
      this.store.markIncomplete(
        runId,
        ownerId,
        result.metrics,
        reason,
        result.profile,
      );
      return {
        ...result,
        status: 'incomplete',
        path: null,
        reason,
      };
    }
    return result;
  }

  private publish(jobId: string, event: TraversalEvent): void {
    const listeners = this.listeners.get(jobId);
    if (!listeners) return;
    for (const listener of listeners) {
      try {
        listener(structuredClone(event));
      } catch {
        listeners.delete(listener);
      }
    }
  }
}
