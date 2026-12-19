import type {
  ArticleIdentity,
  ExtractionState,
  LinkOption,
  ProviderKind,
} from '@wikipath/shared';

export type ProviderErrorCode =
  | 'missing_article'
  | 'invalid_reference'
  | 'temporary_failure'
  | 'resource_limit'
  | 'invalid_data'
  | 'cancelled';

export class GraphProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly networkRequests: number;
  readonly cacheHits: number;

  constructor(
    code: ProviderErrorCode,
    message: string,
    metadata: { networkRequests?: number; cacheHits?: number } = {},
  ) {
    super(message);
    this.name = 'GraphProviderError';
    this.code = code;
    this.networkRequests = metadata.networkRequests ?? 0;
    this.cacheHits = metadata.cacheHits ?? 0;
  }
}

export interface GraphObservation {
  providerKind: ProviderKind;
  options: LinkOption[];
  extractionState: ExtractionState;
  outgoingOptionCount: number | null;
  revisionId: string | null;
  retrievedAt: string | null;
}

export interface ProviderResult<T> {
  value: T;
  networkRequests: number;
  cacheHits: number;
}

export interface GraphProvider {
  readonly kind: ProviderKind;
  resolveArticle(
    reference: string,
    signal?: AbortSignal,
  ): Promise<ProviderResult<ArticleIdentity>>;
  getOutgoingOptions(
    article: ArticleIdentity,
    signal?: AbortSignal,
  ): Promise<ProviderResult<GraphObservation>>;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new GraphProviderError(
      'cancelled',
      'Provider operation was cancelled',
    );
  }
}
