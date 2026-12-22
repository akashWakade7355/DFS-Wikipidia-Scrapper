import type {
  ArticleIdentity,
  ExtractionState,
  LinkOption,
} from '@wikipath/shared';
import {
  GraphProviderError,
  type GraphObservation,
  type ProviderResult,
  type GraphProvider,
  throwIfAborted,
} from './graph-provider.js';

export interface FixtureArticle {
  identity: ArticleIdentity;
  options: LinkOption[];
  extractionState?: ExtractionState;
  delayMs?: number;
}

export interface FixtureFailure {
  code: ConstructorParameters<typeof GraphProviderError>[0];
  message: string;
}

export interface FixtureProviderOptions {
  aliases?: Record<string, string>;
  failures?: Record<string, FixtureFailure>;
  resolveDelayMs?: number;
}

export class FixtureProvider implements GraphProvider {
  readonly kind = 'fixture' as const;
  private readonly articlesById = new Map<string, FixtureArticle>();
  private readonly canonicalIdByReference = new Map<string, string>();
  private readonly failures: Record<string, FixtureFailure>;
  private readonly resolveDelayMs: number;

  constructor(
    articles: FixtureArticle[],
    options: FixtureProviderOptions = {},
  ) {
    this.failures = options.failures ?? {};
    this.resolveDelayMs = options.resolveDelayMs ?? 0;

    for (const article of articles) {
      const pageId = article.identity.pageId;
      if (this.articlesById.has(pageId)) {
        throw new GraphProviderError(
          'invalid_data',
          `Duplicate fixture page ID: ${pageId}`,
        );
      }
      this.validateOptionOrder(article);
      this.articlesById.set(pageId, article);
      this.addReference(article.identity.requestedReference, pageId);
      this.addReference(article.identity.title, pageId);
      this.addReference(article.identity.canonicalUrl, pageId);
      this.addReference(
        `/wiki/${encodeURIComponent(article.identity.title.replaceAll(' ', '_'))}`,
        pageId,
      );
    }

    for (const [alias, pageId] of Object.entries(options.aliases ?? {})) {
      if (!this.articlesById.has(pageId)) {
        throw new GraphProviderError(
          'invalid_data',
          `Fixture alias points to unknown page ID: ${pageId}`,
        );
      }
      this.addReference(alias, pageId);
    }
  }

  async resolveArticle(
    reference: string,
    signal?: AbortSignal,
  ): Promise<ProviderResult<ArticleIdentity>> {
    throwIfAborted(signal);
    await this.wait(this.resolveDelayMs, signal);
    this.throwConfiguredFailure(
      `resolve:${this.normalizeReference(reference)}`,
    );

    const pageId = this.canonicalIdByReference.get(
      this.normalizeReference(reference),
    );
    const article = pageId ? this.articlesById.get(pageId) : undefined;
    if (!article) {
      throw new GraphProviderError(
        'missing_article',
        `No fixture article matches: ${reference}`,
      );
    }

    const canonicalReference = this.normalizeReference(article.identity.title);
    return {
      value: {
        ...article.identity,
        requestedReference: reference,
        dataSource: 'fixture',
        snapshotVersion: null,
        redirectChain:
          this.normalizeReference(reference) === canonicalReference
            ? [...article.identity.redirectChain]
            : [reference, article.identity.title],
      },
      networkRequests: 0,
      cacheHits: 0,
    };
  }

  async getOutgoingOptions(
    articleIdentity: ArticleIdentity,
    signal?: AbortSignal,
  ): Promise<ProviderResult<GraphObservation>> {
    throwIfAborted(signal);
    const article = this.articlesById.get(articleIdentity.pageId);
    if (!article) {
      throw new GraphProviderError(
        'missing_article',
        `No fixture data for canonical page ID: ${articleIdentity.pageId}`,
      );
    }

    await this.wait(article.delayMs ?? 0, signal);
    this.throwConfiguredFailure(`page:${article.identity.pageId}`);
    throwIfAborted(signal);

    const extractionState = article.extractionState ?? 'complete';
    const options = article.options.map((option) => ({ ...option }));

    return {
      value: {
        providerKind: this.kind,
        options,
        extractionState,
        outgoingOptionCount: options.length,
        revisionId: null,
        retrievedAt: null,
        dataSource: 'fixture',
        snapshotVersion: null,
      },
      networkRequests: 0,
      cacheHits: 0,
    };
  }

  private validateOptionOrder(article: FixtureArticle): void {
    article.options.forEach((option, index) => {
      if (
        option.sourceId !== article.identity.pageId ||
        option.orderIndex !== index
      ) {
        throw new GraphProviderError(
          'invalid_data',
          `Fixture options for ${article.identity.pageId} must match their source and array order`,
        );
      }
    });
  }

  private addReference(reference: string, pageId: string): void {
    this.canonicalIdByReference.set(this.normalizeReference(reference), pageId);
  }

  private normalizeReference(reference: string): string {
    const trimmed = reference.trim();
    let title = trimmed;
    try {
      const url = new URL(trimmed);
      if (url.hostname === 'en.wikipedia.org') {
        title = url.pathname.startsWith('/wiki/')
          ? url.pathname.slice('/wiki/'.length)
          : url.pathname;
      }
    } catch {
      title = trimmed.split('#', 1)[0] ?? '';
      if (title.startsWith('/wiki/')) title = title.slice('/wiki/'.length);
    }

    try {
      title = decodeURIComponent(title);
    } catch {
      throw new GraphProviderError(
        'invalid_reference',
        'Fixture reference has invalid URL encoding',
      );
    }

    return title.replaceAll('_', ' ').trim().toLocaleLowerCase('en-US');
  }

  private throwConfiguredFailure(key: string): void {
    const failure = this.failures[key];
    if (failure) throw new GraphProviderError(failure.code, failure.message);
  }

  private wait(delayMs: number, signal?: AbortSignal): Promise<void> {
    if (delayMs <= 0) {
      throwIfAborted(signal);
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, delayMs);
      const onAbort = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        reject(
          new GraphProviderError(
            'cancelled',
            'Provider operation was cancelled',
          ),
        );
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) onAbort();
    });
  }
}
