import {
  PROVISIONAL_LIVE_SETTINGS,
  type OperationalLimits,
} from '@wikipath/shared';
import { GraphProviderError } from '../providers/graph-provider.js';
import { WIKIPEDIA_API_ENDPOINT } from './article-resolver.js';

interface CachedResponse {
  status: number;
  statusText: string;
  headers: Headers;
  body: Uint8Array;
  retrievedAt: string;
  expiresAt: number;
}

interface RunUsage {
  startedAt: number;
  requests: number;
}

export interface SchedulerSettings {
  liveEnabled: boolean;
  userAgent: string;
  limits: OperationalLimits;
  timeoutMs?: number;
  retries?: number;
  retryBaseMs?: number;
  cacheTtlMs?: number;
  cacheMaxEntries?: number;
  cacheMaxBytes?: number;
  now?: () => number;
  wait?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
  fetcher?: typeof fetch;
}

export interface ScheduledResponse {
  response: Response;
  retrievedAt: string;
  networkRequests: number;
  cacheHits: number;
  schedulerWaitMs: number;
  networkMs: number;
}

const defaultWait = (milliseconds: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Request cancelled', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, milliseconds);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Request cancelled', 'AbortError'));
      },
      { once: true },
    );
  });

function errorCode(
  error: unknown,
): ConstructorParameters<typeof GraphProviderError>[0] {
  return error instanceof GraphProviderError ? error.code : 'temporary_failure';
}

function requireSafeRequest(urlValue: string, method: string): URL {
  let url: URL;
  try {
    url = new URL(urlValue);
  } catch {
    throw new GraphProviderError(
      'invalid_reference',
      'Invalid API request URL',
    );
  }
  const endpoint = new URL(WIKIPEDIA_API_ENDPOINT);
  if (
    method.toUpperCase() !== 'GET' ||
    url.origin !== endpoint.origin ||
    url.pathname !== endpoint.pathname ||
    url.username ||
    url.password
  ) {
    throw new GraphProviderError(
      'invalid_reference',
      'Only read-only GET requests to the fixed Wikipedia API endpoint are allowed',
    );
  }
  return url;
}

function contactAddress(userAgent: string): string | null {
  const match = /(?:mailto:)?([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.exec(
    userAgent,
  );
  return match?.[1] ?? null;
}

async function readBounded(
  response: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await response.body?.cancel();
    throw new GraphProviderError(
      'resource_limit',
      `Wikipedia response exceeds the ${maxBytes}-byte limit`,
    );
  }

  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new GraphProviderError(
          'resource_limit',
          `Wikipedia response exceeds the ${maxBytes}-byte limit`,
        );
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof GraphProviderError) throw error;
    if (signal?.aborted) {
      throw new GraphProviderError(
        'cancelled',
        'Wikipedia response read cancelled',
      );
    }
    throw new GraphProviderError(
      'temporary_failure',
      'Wikipedia response could not be read',
    );
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function responseFromCache(entry: CachedResponse): Response {
  return new Response(Uint8Array.from(entry.body).buffer, {
    status: entry.status,
    statusText: entry.statusText,
    headers: entry.headers,
  });
}

export class WikipediaRequestScheduler {
  private readonly settings: Required<
    Pick<
      SchedulerSettings,
      | 'timeoutMs'
      | 'retries'
      | 'retryBaseMs'
      | 'cacheTtlMs'
      | 'cacheMaxEntries'
      | 'cacheMaxBytes'
      | 'now'
      | 'wait'
      | 'fetcher'
    >
  >;
  private queue: Promise<void> = Promise.resolve();
  private readonly runs = new Map<string, RunUsage>();
  private readonly cache = new Map<string, CachedResponse>();
  private cacheBytes = 0;
  private nextRequestAt = 0;

  constructor(private readonly configuration: SchedulerSettings) {
    if (
      configuration.liveEnabled &&
      (!configuration.userAgent.toLowerCase().includes('wikipath') ||
        !contactAddress(configuration.userAgent))
    ) {
      throw new Error(
        'Live requests require a descriptive WikiPath User-Agent with an operator email address',
      );
    }
    this.settings = {
      timeoutMs:
        configuration.timeoutMs ?? configuration.limits.requestTimeoutMs,
      retries: configuration.retries ?? 2,
      retryBaseMs: configuration.retryBaseMs ?? 5_000,
      cacheTtlMs: configuration.cacheTtlMs ?? 5 * 60_000,
      cacheMaxEntries: configuration.cacheMaxEntries ?? 32,
      cacheMaxBytes: configuration.cacheMaxBytes ?? 10_000_000,
      now: configuration.now ?? Date.now,
      wait: configuration.wait ?? defaultWait,
      fetcher: configuration.fetcher ?? fetch,
    };
  }

  async request(
    runId: string,
    urlValue: string,
    init: RequestInit = {},
    signal?: AbortSignal,
  ): Promise<ScheduledResponse> {
    if (!this.configuration.liveEnabled) {
      throw new GraphProviderError(
        'resource_limit',
        'Live Wikipedia requests are disabled by configuration',
      );
    }
    const url = requireSafeRequest(urlValue, init.method ?? 'GET');
    url.searchParams.set('maxlag', '5');
    const cacheKey = url.href;
    const enqueuedAt = performance.now();
    return this.enqueue(async () => {
      let schedulerWaitMs = Math.max(0, performance.now() - enqueuedAt);
      let networkMs = 0;
      const waitAndMeasure = async (
        attempt: number,
        delay?: number,
      ): Promise<void> => {
        const waitStartedAt = this.settings.now();
        try {
          await this.waitBeforeRetry(attempt, signal, delay);
        } finally {
          schedulerWaitMs += Math.max(0, this.settings.now() - waitStartedAt);
        }
      };
      const cached = this.getCached(cacheKey);
      if (cached) {
        return {
          response: responseFromCache(cached),
          retrievedAt: cached.retrievedAt,
          networkRequests: 0,
          cacheHits: 1,
          schedulerWaitMs,
          networkMs,
        };
      }
      const usage = this.usageFor(runId);
      const requests = { count: 0 };
      try {
        for (let attempt = 0; attempt <= this.settings.retries; attempt += 1) {
          if (signal?.aborted) {
            throw new GraphProviderError(
              'cancelled',
              'Wikipedia request cancelled',
              {
                networkRequests: requests.count,
              },
            );
          }
          if (usage.requests >= this.configuration.limits.maxRequests) {
            throw new GraphProviderError(
              'resource_limit',
              'The run has reached its configured Wikipedia request limit',
              { networkRequests: requests.count },
            );
          }
          if (
            this.settings.now() - usage.startedAt >=
            this.configuration.limits.maxRunDurationMs
          ) {
            throw new GraphProviderError(
              'resource_limit',
              'The run has reached its configured time limit',
              { networkRequests: requests.count },
            );
          }

          const pacingDelay = this.nextRequestAt - this.settings.now();
          if (pacingDelay > 0) {
            await waitAndMeasure(0, pacingDelay);
          }

          const timeout = AbortSignal.timeout(this.settings.timeoutMs);
          const requestSignal = signal
            ? AbortSignal.any([signal, timeout])
            : timeout;
          let response: Response;
          usage.requests += 1;
          requests.count += 1;
          this.nextRequestAt =
            this.settings.now() +
            this.configuration.limits.minRequestIntervalMs;
          const requestStartedAt = performance.now();
          try {
            response = await this.settings.fetcher(url, {
              ...init,
              method: 'GET',
              redirect: 'error',
              signal: requestSignal,
              headers: {
                accept: 'application/json',
                ...(init.headers ?? {}),
                'user-agent': this.configuration.userAgent,
              },
            });
          } catch {
            networkMs += Math.max(0, performance.now() - requestStartedAt);
            if (signal?.aborted) {
              throw new GraphProviderError(
                'cancelled',
                'Wikipedia request cancelled',
                {
                  networkRequests: requests.count,
                },
              );
            }
            if (requestSignal.aborted) {
              if (attempt >= this.settings.retries) {
                throw new GraphProviderError(
                  'temporary_failure',
                  `Wikipedia request timed out after ${this.settings.timeoutMs} ms and ${requests.count} attempts`,
                  { networkRequests: requests.count },
                );
              }
              await waitAndMeasure(attempt);
              continue;
            }
            if (attempt >= this.settings.retries) {
              throw new GraphProviderError(
                'temporary_failure',
                'Wikipedia request failed after bounded retries',
                { networkRequests: requests.count },
              );
            }
            await waitAndMeasure(attempt);
            continue;
          }

          let body: Uint8Array;
          try {
            body = await readBounded(
              response,
              this.configuration.limits.maxResponseBytes,
              signal,
            );
          } finally {
            networkMs += Math.max(0, performance.now() - requestStartedAt);
          }
          const retryAfter = response.headers.get('retry-after');
          let isMaxlag = false;
          try {
            const data: unknown = JSON.parse(new TextDecoder().decode(body));
            isMaxlag =
              typeof data === 'object' &&
              data !== null &&
              'error' in data &&
              typeof data.error === 'object' &&
              data.error !== null &&
              'code' in data.error &&
              data.error.code === 'maxlag';
          } catch {
            // Non-JSON responses are parsed and classified by the provider.
          }
          const retryable =
            response.status === 429 ||
            (response.status >= 500 && retryAfter !== null) ||
            isMaxlag;
          if (!retryable || attempt >= this.settings.retries) {
            const result = new Response(Uint8Array.from(body).buffer, {
              status: response.status,
              statusText: response.statusText,
              headers: response.headers,
            });
            const retrievedAt = new Date(this.settings.now()).toISOString();
            if (result.ok) {
              await this.putCached(cacheKey, result.clone(), retrievedAt);
            }
            return {
              response: result,
              retrievedAt,
              networkRequests: requests.count,
              cacheHits: 0,
              schedulerWaitMs,
              networkMs,
            };
          }

          const fallbackMs = this.settings.retryBaseMs * 2 ** attempt;
          const retryAfterMs = retryAfter
            ? Number.isNaN(Number(retryAfter))
              ? Math.max(0, Date.parse(retryAfter) - this.settings.now())
              : Math.max(0, Number(retryAfter) * 1_000)
            : 0;
          const delay = Math.max(fallbackMs, retryAfterMs);
          const remaining =
            this.configuration.limits.maxRunDurationMs -
            (this.settings.now() - usage.startedAt);
          if (delay > remaining) {
            throw new GraphProviderError(
              'resource_limit',
              'Retry delay exceeds the remaining configured run time',
              { networkRequests: requests.count },
            );
          }
          await waitAndMeasure(attempt, delay);
        }
        throw new GraphProviderError(
          'temporary_failure',
          'Wikipedia retries exhausted',
          {
            networkRequests: requests.count,
          },
        );
      } catch (error) {
        if (error instanceof GraphProviderError) {
          throw new GraphProviderError(errorCode(error), error.message, {
            networkRequests: requests.count,
            cacheHits: 0,
            profile: { schedulerWaitMs, networkMs },
          });
        }
        throw new GraphProviderError(
          signal?.aborted ? 'cancelled' : 'temporary_failure',
          'Wikipedia request did not complete',
          {
            networkRequests: requests.count,
            cacheHits: 0,
            profile: { schedulerWaitMs, networkMs },
          },
        );
      }
    }, signal);
  }

  clearCache(): void {
    this.cache.clear();
    this.cacheBytes = 0;
  }

  private usageFor(runId: string): RunUsage {
    let usage = this.runs.get(runId);
    if (!usage) {
      usage = { startedAt: this.settings.now(), requests: 0 };
      this.runs.set(runId, usage);
      if (this.runs.size > 1_000) {
        const oldest = this.runs.keys().next().value as string | undefined;
        if (oldest) this.runs.delete(oldest);
      }
    }
    return usage;
  }

  private async enqueue<T>(
    operation: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const previous = this.queue;
    let release!: () => void;
    this.queue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      if (signal?.aborted) {
        throw new GraphProviderError(
          'cancelled',
          'Wikipedia request cancelled',
        );
      }
      return await operation();
    } finally {
      release();
    }
  }

  private async waitBeforeRetry(
    attempt: number,
    signal?: AbortSignal,
    delay = this.settings.retryBaseMs * 2 ** attempt,
  ): Promise<void> {
    try {
      await this.settings.wait(delay, signal);
    } catch {
      throw new GraphProviderError(
        'cancelled',
        'Wikipedia retry was cancelled',
      );
    }
  }

  private getCached(key: string): CachedResponse | undefined {
    const item = this.cache.get(key);
    if (!item) return undefined;
    if (item.expiresAt <= this.settings.now()) {
      this.removeCached(key);
      return undefined;
    }
    this.cache.delete(key);
    this.cache.set(key, item);
    return item;
  }

  private async putCached(
    key: string,
    response: Response,
    retrievedAt: string,
  ): Promise<void> {
    const ttl = Math.min(
      this.settings.cacheTtlMs,
      Number(
        response.headers.get('cache-control')?.match(/max-age=(\d+)/i)?.[1] ??
          Infinity,
      ) * 1_000,
    );
    if (ttl <= 0) return;
    const body = new Uint8Array(await response.arrayBuffer());
    if (body.byteLength > this.settings.cacheMaxBytes) return;
    this.removeCached(key);
    this.cache.set(key, {
      status: response.status,
      statusText: response.statusText,
      headers: new Headers(response.headers),
      body,
      retrievedAt,
      expiresAt: this.settings.now() + ttl,
    });
    this.cacheBytes += body.byteLength;
    while (
      this.cache.size > this.settings.cacheMaxEntries ||
      this.cacheBytes > this.settings.cacheMaxBytes
    ) {
      const oldest = this.cache.keys().next().value as string | undefined;
      if (!oldest) break;
      this.removeCached(oldest);
    }
  }

  private removeCached(key: string): void {
    const entry = this.cache.get(key);
    if (!entry) return;
    this.cacheBytes -= entry.body.byteLength;
    this.cache.delete(key);
  }
}

export const mediaWikiRequestScheduler = new WikipediaRequestScheduler({
  liveEnabled: false,
  userAgent: '',
  limits: PROVISIONAL_LIVE_SETTINGS.limits,
});
