import { z } from 'zod';

export const MIN_ARTICLE_BUDGET = 1;
export const MAX_ARTICLE_BUDGET = 100_000;
export const DEFAULT_ARTICLE_BUDGET = 1_000;
export const TraversalModeSchema = z.enum(['strict', 'guided']);
export type TraversalMode = z.infer<typeof TraversalModeSchema>;

function isArticleUrlShape(value: string): boolean {
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'en.wikipedia.org' ||
      url.username !== '' ||
      url.password !== '' ||
      url.port !== '' ||
      !url.pathname.startsWith('/wiki/')
    ) {
      return false;
    }
    const encodedTitle = url.pathname.slice('/wiki/'.length);
    if (!encodedTitle || !decodeURIComponent(encodedTitle).trim()) return false;
    return [...url.searchParams.keys()].every(
      (key) =>
        key.toLocaleLowerCase('en-US').startsWith('utm_') ||
        ['fbclid', 'gclid'].includes(key.toLowerCase()),
    );
  } catch {
    return false;
  }
}

export const ArticleUrlSchema = z.string().trim().refine(isArticleUrlShape, {
  message: 'Enter an HTTPS English Wikipedia article URL',
});

export const ProviderKindSchema = z.enum([
  'fixture',
  'cached',
  'live',
  'hybrid',
]);
export type ProviderKind = z.infer<typeof ProviderKindSchema>;

export const ArticleDataSourceSchema = z.enum([
  'fixture',
  'live-wikipedia',
  'kiwix',
]);
export type ArticleDataSource = z.infer<typeof ArticleDataSourceSchema>;

export const ExtractionStateSchema = z.enum([
  'uninspected',
  'complete',
  'partial',
  'failed',
]);
export type ExtractionState = z.infer<typeof ExtractionStateSchema>;

export const ArticleIdentitySchema = z.object({
  pageId: z.string().min(1),
  title: z.string().min(1),
  canonicalUrl: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'en.wikipedia.org';
  }, 'Must be a canonical English Wikipedia URL'),
  namespace: z.literal(0),
  requestedReference: z.string().min(1),
  redirectChain: z.array(z.string().min(1)).default([]),
  dataSource: ArticleDataSourceSchema.optional(),
  snapshotVersion: z.string().min(1).nullable().optional(),
});
export type ArticleIdentity = z.infer<typeof ArticleIdentitySchema>;

export const SearchProfileSchema = z.object({
  resolutionMs: z.number().nonnegative(),
  parsingMs: z.number().nonnegative(),
  schedulerWaitMs: z.number().nonnegative(),
  networkMs: z.number().nonnegative(),
  identityCacheHits: z.number().int().nonnegative(),
  extractedLinksCacheHits: z.number().int().nonnegative(),
  kiwixRequests: z.number().int().nonnegative().default(0),
  kiwixCacheHits: z.number().int().nonnegative().default(0),
  kiwixMs: z.number().nonnegative().default(0),
  relevanceScoringMs: z.number().nonnegative().default(0),
});
export type SearchProfile = z.infer<typeof SearchProfileSchema>;

export const emptySearchProfile = (): SearchProfile => ({
  resolutionMs: 0,
  parsingMs: 0,
  schedulerWaitMs: 0,
  networkMs: 0,
  identityCacheHits: 0,
  extractedLinksCacheHits: 0,
  kiwixRequests: 0,
  kiwixCacheHits: 0,
  kiwixMs: 0,
  relevanceScoringMs: 0,
});

export const SearchInputSchema = z
  .object({
    sourceUrl: ArticleUrlSchema,
    targetUrl: ArticleUrlSchema,
    maxArticles: z
      .number()
      .int()
      .min(MIN_ARTICLE_BUDGET)
      .max(MAX_ARTICLE_BUDGET)
      .default(DEFAULT_ARTICLE_BUDGET),
    traversalMode: TraversalModeSchema.default('strict'),
  })
  .strict();
export type SearchInput = z.infer<typeof SearchInputSchema>;

export const StartSearchRequestSchema = SearchInputSchema.extend({
  provider: z.literal('live').default('live'),
});
export type StartSearchRequest = z.infer<typeof StartSearchRequestSchema>;

export const OpaqueJobIdSchema = z.uuid();
export const PageQuerySchema = z.object({
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type PageQuery = z.infer<typeof PageQuerySchema>;

export const OperationalLimitsSchema = z.object({
  maxRequests: z.number().int().positive(),
  requestTimeoutMs: z.number().int().positive(),
  minRequestIntervalMs: z.number().int().nonnegative(),
  maxRunDurationMs: z.number().int().positive(),
  maxResponseBytes: z.number().int().positive(),
});
export type OperationalLimits = z.infer<typeof OperationalLimitsSchema>;

export const PROVISIONAL_LIVE_SETTINGS = Object.freeze({
  liveEnabled: false,
  settingsStatus: 'provisional_unvalidated' as const,
  limits: Object.freeze({
    maxRequests: 100,
    requestTimeoutMs: 15_000,
    minRequestIntervalMs: 1_000,
    maxRunDurationMs: 180_000,
    maxResponseBytes: 5_000_000,
  }),
});

export const LinkOptionStatusSchema = z.enum([
  'pending',
  'child_visit',
  'already_visited',
  'ineligible',
  'retrieval_failed',
  'budget_blocked',
  'target_missing',
]);
export type LinkOptionStatus = z.infer<typeof LinkOptionStatusSchema>;

export const RelevanceEvidenceSchema = z.object({
  score: z.number().int().min(0).max(1_000),
  guidedOrder: z.number().int().positive(),
  canonicalIdentityMatch: z.boolean(),
  exactTitleMatch: z.boolean(),
  titleSimilarity: z.number().int().min(0).max(100),
  keywordOverlap: z.number().int().min(0).max(100),
  labelSimilarity: z.number().int().min(0).max(100),
  contextOverlap: z.number().int().min(0).max(100),
});
export type RelevanceEvidence = z.infer<typeof RelevanceEvidenceSchema>;

export const LinkOptionSchema = z.object({
  optionId: z.string().min(1),
  sourceId: z.string().min(1),
  orderIndex: z.number().int().nonnegative(),
  originalHref: z.string().min(1),
  safeClickUrl: z.string().min(1),
  observedLabel: z.string().nullable(),
  context: z.string().nullable(),
  targetReference: z.string().min(1),
  targetPageId: z.string().min(1).nullable(),
  redirectChain: z.array(z.string().min(1)).default([]),
  status: LinkOptionStatusSchema,
  failureReason: z.string().min(1).optional(),
  relevance: RelevanceEvidenceSchema.optional(),
});
export type LinkOption = z.infer<typeof LinkOptionSchema>;

export const ArticleNodeStatusSchema = z.enum([
  'visited',
  'active',
  'exhausted',
  'failed',
  'target',
]);
export type ArticleNodeStatus = z.infer<typeof ArticleNodeStatusSchema>;

export const ArticleNodeSchema = z.object({
  nodeId: z.string().min(1),
  article: ArticleIdentitySchema,
  parentId: z.string().min(1).nullable(),
  incomingOptionId: z.string().min(1).nullable(),
  depth: z.number().int().nonnegative(),
  visitSequence: z.number().int().positive(),
  status: ArticleNodeStatusSchema,
  extractionState: ExtractionStateSchema,
  outgoingOptionCount: z.number().int().nonnegative().nullable(),
  childCount: z.number().int().nonnegative(),
  revisionId: z.string().min(1).nullable(),
  retrievedAt: z.iso.datetime().nullable(),
  observationSource: ArticleDataSourceSchema.optional(),
  snapshotVersion: z.string().min(1).nullable().optional(),
});
export type ArticleNode = z.infer<typeof ArticleNodeSchema>;

export const TerminalStatusSchema = z.enum([
  'found',
  'limit_reached',
  'search_exhausted',
  'incomplete',
  'cancelled',
  'invalid_input',
]);
export type TerminalStatus = z.infer<typeof TerminalStatusSchema>;

export const SearchStateSchema = z.union([
  z.literal('validating'),
  z.literal('running'),
  TerminalStatusSchema,
]);
export type SearchState = z.infer<typeof SearchStateSchema>;

export const SearchMetricsSchema = z.object({
  uniqueVisits: z.number().int().nonnegative(),
  linksExamined: z.number().int().nonnegative(),
  optionsExtracted: z.number().int().nonnegative(),
  normalBacktracks: z.number().int().nonnegative(),
  failedBranchReturns: z.number().int().nonnegative(),
  retrievalFailures: z.number().int().nonnegative(),
  networkRequests: z.number().int().nonnegative(),
  cacheHits: z.number().int().nonnegative(),
  currentDepth: z.number().int().nonnegative().nullable(),
  maximumDepth: z.number().int().nonnegative(),
  elapsedMs: z.number().nonnegative(),
});
export type SearchMetrics = z.infer<typeof SearchMetricsSchema>;

const EventBaseSchema = z.object({
  jobId: z.string().min(1),
  sequence: z.number().int().positive(),
  observedAt: z.iso.datetime(),
  metrics: SearchMetricsSchema,
});

export const TraversalEventSchema = z.discriminatedUnion('kind', [
  EventBaseSchema.extend({
    kind: z.literal('validated'),
    sourceId: z.string().min(1),
    targetId: z.string().min(1),
  }),
  EventBaseSchema.extend({
    kind: z.literal('node_entered'),
    article: ArticleIdentitySchema,
    nodeId: z.string().min(1),
    parentId: z.string().min(1).nullable(),
    incomingOptionId: z.string().min(1).nullable(),
    depth: z.number().int().nonnegative(),
  }),
  EventBaseSchema.extend({
    kind: z.literal('options_extracted'),
    nodeId: z.string().min(1),
    optionCount: z.number().int().nonnegative().nullable(),
    extractionState: ExtractionStateSchema,
  }),
  EventBaseSchema.extend({
    kind: z.literal('link_considered'),
    nodeId: z.string().min(1),
    optionId: z.string().min(1),
    orderIndex: z.number().int().nonnegative(),
    guidedOrder: z.number().int().positive().optional(),
  }),
  EventBaseSchema.extend({
    kind: z.literal('link_skipped'),
    nodeId: z.string().min(1),
    optionId: z.string().min(1),
    reason: z.string().min(1),
  }),
  EventBaseSchema.extend({
    kind: z.literal('branch_returned'),
    fromNodeId: z.string().min(1),
    toNodeId: z.string().min(1).nullable(),
    reason: z.enum(['exhausted', 'retrieval_failed', 'partial_extraction']),
  }),
  EventBaseSchema.extend({
    kind: z.literal('retrieval_failed'),
    nodeId: z.string().min(1),
    category: z.enum([
      'temporary',
      'resource_limit',
      'invalid_data',
      'cancelled',
    ]),
    message: z.string().min(1),
  }),
  EventBaseSchema.extend({
    kind: z.literal('provider_wait'),
    operation: z.string().min(1),
  }),
  EventBaseSchema.extend({
    kind: z.literal('progress'),
    currentNodeId: z.string().min(1).nullable(),
  }),
  EventBaseSchema.extend({
    kind: z.literal('run_finished'),
    status: TerminalStatusSchema,
    reason: z.string().nullable(),
    profile: SearchProfileSchema,
  }),
]);
export type TraversalEvent = z.infer<typeof TraversalEventSchema>;

export const SearchJobSchema = z.object({
  jobId: z.string().min(1),
  source: ArticleIdentitySchema.nullable(),
  target: ArticleIdentitySchema.nullable(),
  requestedArticleBudget: z.number().int().min(1).max(MAX_ARTICLE_BUDGET),
  traversalMode: TraversalModeSchema.default('strict'),
  operationalLimits: OperationalLimitsSchema,
  providerKind: ProviderKindSchema,
  settingsStatus: z.enum([
    'validated',
    'provisional_unvalidated',
    'not_applicable',
  ]),
  state: SearchStateSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  terminalReason: z.string().nullable().default(null),
  profile: SearchProfileSchema.default(emptySearchProfile()),
  metrics: SearchMetricsSchema,
  rootId: z.string().min(1).nullable(),
  resultAvailable: z.boolean(),
});
export type SearchJob = z.infer<typeof SearchJobSchema>;

export const PathStepSchema = z.object({
  position: z.number().int().positive(),
  from: ArticleIdentitySchema,
  optionId: z.string().min(1),
  observedLabel: z.string().nullable(),
  originalHref: z.string().min(1),
  safeClickUrl: z.string().min(1),
  context: z.string().nullable(),
  next: ArticleIdentitySchema,
  redirectChain: z.array(z.string().min(1)).default([]),
  observationSource: ArticleDataSourceSchema.optional(),
  snapshotVersion: z.string().min(1).nullable().optional(),
});
export type PathStep = z.infer<typeof PathStepSchema>;

export const NavigationPathSchema = z
  .object({
    status: z.literal('found'),
    source: ArticleIdentitySchema,
    target: ArticleIdentitySchema,
    steps: z.array(PathStepSchema),
    pathClickCount: z.number().int().nonnegative(),
    providerKind: ProviderKindSchema,
  })
  .superRefine((path, context) => {
    if (path.pathClickCount !== path.steps.length) {
      context.addIssue({
        code: 'custom',
        message: 'Path click count must equal step count',
      });
    }
  });
export type NavigationPath = z.infer<typeof NavigationPathSchema>;

export const PathUnavailableSchema = z.object({
  status: z.enum([
    'limit_reached',
    'search_exhausted',
    'incomplete',
    'cancelled',
    'invalid_input',
  ]),
  reason: z.string().min(1),
});
export type PathUnavailable = z.infer<typeof PathUnavailableSchema>;

export function createPageSchema<T extends z.ZodType>(itemSchema: T) {
  return z.object({
    items: z.array(itemSchema),
    nextCursor: z.string().min(1).nullable(),
    totalCount: z.number().int().nonnegative(),
  });
}

export const ErrorCodeSchema = z.enum([
  'invalid_request',
  'invalid_input',
  'not_found',
  'expired',
  'active_job_exists',
  'path_unavailable',
  'resource_limit',
  'provider_failure',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  code: ErrorCodeSchema,
  message: z.string().min(1),
  details: z.record(z.string(), z.unknown()).optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
