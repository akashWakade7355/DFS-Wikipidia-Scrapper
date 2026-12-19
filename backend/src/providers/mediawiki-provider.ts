import { randomUUID } from 'node:crypto';
import type { ArticleIdentity } from '@wikipath/shared';
import { z } from 'zod';
import { ArticleResolver } from '../services/article-resolver.js';
import { extractArticleLinks } from '../services/article-link-extractor.js';
import {
  mediaWikiRequestScheduler,
  type WikipediaRequestScheduler,
} from '../services/wikipedia-request-scheduler.js';
import {
  GraphProviderError,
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
  now?: () => Date;
}

interface OperationUsage {
  networkRequests: number;
  cacheHits: number;
}

function apiUrl(params: Record<string, string>): string {
  const url = new URL('https://en.wikipedia.org/w/api.php');
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return url.href;
}

export class MediaWikiProvider implements GraphProvider {
  readonly kind = 'live' as const;
  private readonly runId: string;
  private readonly scheduler: WikipediaRequestScheduler;
  private readonly now: () => Date;
  private readonly resolver: ArticleResolver;
  private usage: OperationUsage = { networkRequests: 0, cacheHits: 0 };

  constructor(options: MediaWikiProviderOptions = {}) {
    this.runId = options.runId ?? randomUUID();
    this.scheduler = options.scheduler ?? mediaWikiRequestScheduler;
    this.now = options.now ?? (() => new Date());
    this.resolver = new ArticleResolver(async (input, init) => {
      const result = await this.scheduledFetch(String(input), init ?? {});
      return result;
    });
  }

  async resolveArticle(
    reference: string,
    signal?: AbortSignal,
  ): Promise<ProviderResult<ArticleIdentity>> {
    this.usage = { networkRequests: 0, cacheHits: 0 };
    try {
      const value = await this.resolver.resolve(reference, signal);
      return { value, ...this.usage };
    } catch (error) {
      throw this.withUsage(error);
    }
  }

  async getOutgoingOptions(
    article: ArticleIdentity,
    signal?: AbortSignal,
  ): Promise<ProviderResult<GraphObservation>> {
    this.usage = { networkRequests: 0, cacheHits: 0 };
    const url = apiUrl({
      action: 'parse',
      pageid: article.pageId,
      prop: 'text',
      disabletoc: '1',
      format: 'json',
      formatversion: '2',
    });

    try {
      const response = await this.scheduledFetch(url, signal ? { signal } : {});
      if (!response.ok) {
        throw new GraphProviderError(
          response.status === 429 || response.status >= 500
            ? 'temporary_failure'
            : 'invalid_data',
          `Wikipedia article retrieval returned HTTP ${response.status}`,
        );
      }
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
        retrievedAt: this.now().toISOString(),
      });
      return {
        value: {
          providerKind: this.usage.cacheHits > 0 ? 'cached' : 'live',
          options: extracted.options,
          extractionState: extracted.extractionState,
          outgoingOptionCount: extracted.outgoingOptionCount,
          revisionId: extracted.revisionId,
          retrievedAt: extracted.retrievedAt,
        },
        ...this.usage,
      };
    } catch (error) {
      throw this.withUsage(error);
    }
  }

  private async scheduledFetch(
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    try {
      const result = await this.scheduler.request(
        this.runId,
        url,
        init,
        init.signal ?? undefined,
      );
      this.usage.networkRequests += result.networkRequests;
      this.usage.cacheHits += result.cacheHits;
      return result.response;
    } catch (error) {
      if (error instanceof GraphProviderError) {
        this.usage.networkRequests += error.networkRequests;
        this.usage.cacheHits += error.cacheHits;
      }
      throw error;
    }
  }

  private withUsage(error: unknown): GraphProviderError {
    if (error instanceof GraphProviderError) {
      return new GraphProviderError(error.code, error.message, this.usage);
    }
    return new GraphProviderError(
      'invalid_data',
      'Wikipedia provider could not process the response',
      this.usage,
    );
  }
}
