import {
  ArticleNodeSchema,
  emptySearchProfile,
  MAX_ARTICLE_BUDGET,
  NavigationPathSchema,
  SearchMetricsSchema,
  SearchProfileSchema,
  TraversalEventSchema,
  type ArticleIdentity,
  type ArticleNode,
  type LinkOption,
  type NavigationPath,
  type SearchInput,
  type SearchMetrics,
  type SearchProfile,
  type TerminalStatus,
  type TraversalEvent,
} from '@wikipath/shared';
import {
  GraphProviderError,
  type ArticleResolution,
  type GraphObservation,
  type GraphProvider,
  type ProviderResult,
} from '../providers/graph-provider.js';
import { rankGuidedOptions } from './relevance-scoring.js';

type EventBaseField = 'jobId' | 'sequence' | 'observedAt' | 'metrics';
type EventPayload = TraversalEvent extends infer Event
  ? Event extends TraversalEvent
    ? Omit<Event, EventBaseField>
    : never
  : never;

interface StackFrame {
  article: ArticleIdentity;
  nextOptionIndex: number;
  options?: LinkOption[];
  candidateOrder?: number[];
  extractionState?: GraphObservation['extractionState'];
  resolutions?: Map<number, ArticleResolution>;
}

interface ParentLink {
  parentId: string;
  optionId: string;
}

export interface DfsExecutionOptions {
  jobId?: string;
  signal?: AbortSignal;
  maxDurationMs?: number;
  yieldEvery?: number;
  onEvent?: (event: TraversalEvent) => boolean | void;
}

export interface DfsResult {
  jobId: string;
  status: TerminalStatus;
  source: ArticleIdentity | null;
  target: ArticleIdentity | null;
  nodes: ArticleNode[];
  optionsByNode: Record<string, LinkOption[]>;
  visitSequence: string[];
  events: TraversalEvent[];
  metrics: SearchMetrics;
  profile: SearchProfile;
  path: NavigationPath | null;
  reason: string | null;
}

const defaultMetrics = (): SearchMetrics => ({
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
});

function isAbortError(error: unknown): boolean {
  return error instanceof GraphProviderError && error.code === 'cancelled';
}

function errorCategory(
  error: unknown,
): 'temporary' | 'resource_limit' | 'invalid_data' | 'cancelled' {
  if (!(error instanceof GraphProviderError)) return 'invalid_data';
  switch (error.code) {
    case 'temporary_failure':
      return 'temporary';
    case 'resource_limit':
      return 'resource_limit';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'invalid_data';
  }
}

function cloneOption(option: LinkOption): LinkOption {
  return { ...option, redirectChain: [...option.redirectChain] };
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

export async function runDepthFirstSearch(
  provider: GraphProvider,
  input: SearchInput,
  executionOptions: DfsExecutionOptions = {},
): Promise<DfsResult> {
  const jobId = executionOptions.jobId ?? `fixture-run-${crypto.randomUUID()}`;
  const maxDurationMs =
    executionOptions.maxDurationMs ?? Number.POSITIVE_INFINITY;
  const yieldEvery = executionOptions.yieldEvery ?? 100;
  const startedAt = performance.now();
  const timeoutController = new AbortController();
  const timeoutId = Number.isFinite(maxDurationMs)
    ? setTimeout(() => timeoutController.abort(), maxDurationMs)
    : undefined;
  const signal = executionOptions.signal
    ? AbortSignal.any([executionOptions.signal, timeoutController.signal])
    : timeoutController.signal;

  const metrics = defaultMetrics();
  const nodesById = new Map<string, ArticleNode>();
  const optionsByNode = new Map<string, LinkOption[]>();
  const visitedPageIds = new Set<string>();
  const parentLinks = new Map<string, ParentLink>();
  const visitSequence: string[] = [];
  const events: TraversalEvent[] = [];
  const stack: StackFrame[] = [];
  let source: ArticleIdentity | null = null;
  let target: ArticleIdentity | null = null;
  let terminalStatus: TerminalStatus | null = null;
  let reason: string | null = null;
  let loopTicks = 0;
  let unresolvedFailures = false;
  let unresolvedFailureReason: string | null = null;
  let eventSinkRefused = false;
  const profile = emptySearchProfile();

  const updateElapsed = () => {
    metrics.elapsedMs = Math.max(0, performance.now() - startedAt);
    metrics.currentDepth = stack.length > 0 ? stack.length - 1 : null;
  };

  const snapshotMetrics = (): SearchMetrics => {
    updateElapsed();
    return SearchMetricsSchema.parse(metrics);
  };

  const recordEvent = (payload: EventPayload) => {
    const event = TraversalEventSchema.parse({
      ...payload,
      jobId,
      sequence: events.length + 1,
      observedAt: new Date().toISOString(),
      metrics: snapshotMetrics(),
    });
    events.push(event);
    if (!eventSinkRefused && executionOptions.onEvent?.(event) === false) {
      eventSinkRefused = true;
      timeoutController.abort('evidence_storage_limit');
    }
  };

  const applyProviderResult = <T>(operation: ProviderResult<T>): T => {
    metrics.networkRequests += operation.networkRequests;
    metrics.cacheHits += operation.cacheHits;
    for (const [key, value] of Object.entries(operation.profile ?? {})) {
      profile[key as keyof SearchProfile] += value;
    }
    return operation.value;
  };

  const applyProviderErrorMetrics = (error: unknown): void => {
    if (error instanceof GraphProviderError) {
      metrics.networkRequests += error.networkRequests;
      metrics.cacheHits += error.cacheHits;
      for (const [key, value] of Object.entries(error.profile)) {
        profile[key as keyof SearchProfile] += value;
      }
    }
  };

  const finish = (
    status: TerminalStatus,
    finishReason: string | null = null,
  ): void => {
    if (terminalStatus !== null) return;
    terminalStatus = status;
    reason = finishReason;
    stack.length = 0;
    updateElapsed();
    recordEvent({
      kind: 'run_finished',
      status,
      reason: finishReason,
      profile: SearchProfileSchema.parse(profile),
    });
  };

  const result = (path: NavigationPath | null = null): DfsResult => {
    updateElapsed();
    return {
      jobId,
      status: terminalStatus ?? 'incomplete',
      source,
      target,
      nodes: [...nodesById.values()],
      optionsByNode: Object.fromEntries(
        [...optionsByNode].map(([nodeId, options]) => [
          nodeId,
          options.map(cloneOption),
        ]),
      ),
      visitSequence: [...visitSequence],
      events: [...events],
      metrics: snapshotMetrics(),
      profile: SearchProfileSchema.parse(profile),
      path,
      reason,
    };
  };

  const isUserCancelled = () => Boolean(executionOptions.signal?.aborted);
  const handleCancellation = () => {
    if (terminalStatus !== null) return;
    finish(
      isUserCancelled() ? 'cancelled' : 'incomplete',
      isUserCancelled()
        ? 'Search cancelled by the user'
        : eventSinkRefused
          ? 'Run stopped because its evidence storage limit was reached'
          : maxDurationMs >= 1_000
            ? `Search time limit reached after ${Math.round(maxDurationMs / 1_000)} seconds`
            : `Search time limit reached after ${Math.max(1, Math.round(maxDurationMs))} ms`,
    );
  };

  const yieldIfNeeded = async (): Promise<boolean> => {
    loopTicks += 1;
    if (loopTicks % yieldEvery !== 0) return false;
    await yieldToEventLoop();
    if (signal.aborted) {
      handleCancellation();
      return true;
    }
    return false;
  };

  const addVisitedNode = (
    article: ArticleIdentity,
    parentId: string | null,
    option: LinkOption | null,
    depth: number,
  ) => {
    const nodeId = article.pageId;
    const node = ArticleNodeSchema.parse({
      nodeId,
      article,
      parentId,
      incomingOptionId: option?.optionId ?? null,
      depth,
      visitSequence: visitSequence.length + 1,
      status: 'active',
      extractionState: 'uninspected',
      outgoingOptionCount: null,
      childCount: 0,
      revisionId: null,
      retrievedAt: null,
    });
    nodesById.set(nodeId, node);
    visitedPageIds.add(nodeId);
    visitSequence.push(nodeId);
    if (parentId !== null && option !== null) {
      parentLinks.set(nodeId, { parentId, optionId: option.optionId });
      const parent = nodesById.get(parentId);
      if (parent) {
        parent.childCount += 1;
        parent.status = 'visited';
      }
    }
    metrics.uniqueVisits = visitedPageIds.size;
    metrics.maximumDepth = Math.max(metrics.maximumDepth, depth);
    stack.push({ article, nextOptionIndex: 0 });
    recordEvent({
      kind: 'node_entered',
      article,
      nodeId,
      parentId,
      incomingOptionId: option?.optionId ?? null,
      depth,
    });
  };

  const preResolveOptions = async (
    frame: StackFrame,
    startCursor: number,
  ): Promise<void> => {
    if (!provider.resolveArticles || !frame.options) return;
    // Batch identity metadata only; the DFS cursor still consumes and enters
    // options one at a time in the provider's recorded order.
    frame.resolutions ??= new Map();
    const indices: number[] = [];
    const references: string[] = [];
    for (
      let cursor = startCursor;
      cursor < frame.options.length && indices.length < 50;
      cursor += 1
    ) {
      const index = frame.candidateOrder?.[cursor] ?? cursor;
      const option = frame.options[index]!;
      if (option.targetPageId !== null || frame.resolutions.has(index))
        continue;
      indices.push(index);
      references.push(option.targetReference);
    }
    if (references.length === 0) return;
    const resolutions = applyProviderResult(
      await provider.resolveArticles(references, signal),
    );
    if (resolutions.length !== indices.length) {
      throw new GraphProviderError(
        'invalid_data',
        'Provider returned an incomplete title-resolution batch',
      );
    }
    indices.forEach((index, position) => {
      frame.resolutions!.set(index, resolutions[position]!);
    });
  };

  const setOptionStatus = (
    sourceId: string,
    optionId: string,
    status: LinkOption['status'],
    failureReason?: string,
  ) => {
    const options = optionsByNode.get(sourceId);
    const optionIndex =
      options?.findIndex((candidate) => candidate.optionId === optionId) ?? -1;
    const option = options?.[optionIndex];
    if (!options || optionIndex < 0 || !option) return;
    const updated: LinkOption = { ...option, status };
    if (failureReason === undefined) delete updated.failureReason;
    else updated.failureReason = failureReason;
    options[optionIndex] = updated;
  };

  const resolveInputs = async (): Promise<{
    source: ArticleIdentity;
    target: ArticleIdentity;
  } | null> => {
    let resolvedSource: ArticleIdentity;
    let resolvedTarget: ArticleIdentity;
    try {
      if (provider.resolveArticles) {
        const batch = applyProviderResult(
          await provider.resolveArticles(
            [input.sourceUrl, input.targetUrl],
            signal,
          ),
        );
        const sourceResolution = batch[0];
        const targetResolution = batch[1];
        if (!sourceResolution?.identity) {
          throw new GraphProviderError(
            sourceResolution?.error.code ?? 'invalid_data',
            sourceResolution?.error.message ??
              'Source article resolution failed',
          );
        }
        if (!targetResolution?.identity) {
          throw new GraphProviderError(
            targetResolution?.error.code ?? 'invalid_data',
            targetResolution?.error.message ??
              'Destination article resolution failed',
          );
        }
        resolvedSource = sourceResolution.identity;
        resolvedTarget = targetResolution.identity;
      } else {
        resolvedSource = applyProviderResult(
          await provider.resolveArticle(input.sourceUrl, signal),
        );
        if (signal.aborted) {
          handleCancellation();
          return null;
        }
        resolvedTarget = applyProviderResult(
          await provider.resolveArticle(input.targetUrl, signal),
        );
      }
      if (signal.aborted) {
        handleCancellation();
        return null;
      }
    } catch (error) {
      applyProviderErrorMetrics(error);
      if (signal.aborted || isAbortError(error)) {
        handleCancellation();
      } else if (
        error instanceof GraphProviderError &&
        (error.code === 'missing_article' || error.code === 'invalid_reference')
      ) {
        finish('invalid_input', error.message);
      } else {
        finish(
          'incomplete',
          error instanceof Error ? error.message : 'Input validation failed',
        );
      }
      return null;
    }

    recordEvent({
      kind: 'validated',
      sourceId: resolvedSource.pageId,
      targetId: resolvedTarget.pageId,
    });
    return { source: resolvedSource, target: resolvedTarget };
  };

  try {
    if (!Number.isSafeInteger(yieldEvery) || yieldEvery < 1) {
      finish(
        'incomplete',
        'Traversal yield interval must be a positive integer',
      );
      return result();
    }
    if (!(maxDurationMs > 0)) {
      finish('incomplete', 'Search duration limit must be positive');
      return result();
    }
    if (
      input.maxArticles < 1 ||
      input.maxArticles > MAX_ARTICLE_BUDGET ||
      !Number.isInteger(input.maxArticles)
    ) {
      finish(
        'invalid_input',
        `Article budget must be an integer between 1 and ${MAX_ARTICLE_BUDGET}`,
      );
      return result();
    }
    if (!input.sourceUrl.trim() || !input.targetUrl.trim()) {
      finish('invalid_input', 'Both source and destination are required');
      return result();
    }

    const resolvedInputs = await resolveInputs();
    if (!resolvedInputs || terminalStatus !== null) return result();
    source = resolvedInputs.source;
    target = resolvedInputs.target;
    const rootArticle = resolvedInputs.source;
    const destinationArticle = resolvedInputs.target;
    if (signal.aborted) {
      handleCancellation();
      return result();
    }

    addVisitedNode(rootArticle, null, null, 0);
    if (rootArticle.pageId === destinationArticle.pageId) {
      const rootNode = nodesById.get(rootArticle.pageId);
      if (rootNode) rootNode.status = 'target';
      const path = NavigationPathSchema.parse({
        status: 'found',
        source: rootArticle,
        target: destinationArticle,
        steps: [],
        pathClickCount: 0,
        providerKind: provider.kind,
      });
      finish('found');
      return result(path);
    }

    while (stack.length > 0 && terminalStatus === null) {
      if (signal.aborted) {
        handleCancellation();
        break;
      }
      if (performance.now() - startedAt >= maxDurationMs) {
        finish('incomplete', 'Search duration limit reached');
        break;
      }

      const frame = stack[stack.length - 1];
      if (!frame) break;
      const currentNode = nodesById.get(frame.article.pageId);
      if (!currentNode) {
        finish(
          'incomplete',
          'Internal traversal state lost the current article',
        );
        break;
      }

      if (frame.options === undefined) {
        try {
          const observation = applyProviderResult(
            await provider.getOutgoingOptions(frame.article, signal),
          );
          if (signal.aborted) {
            handleCancellation();
            break;
          }
          let options = observation.options.map(cloneOption);
          if (
            options.some(
              (option, index) =>
                option.sourceId !== frame.article.pageId ||
                option.orderIndex !== index,
            )
          ) {
            throw new GraphProviderError(
              'invalid_data',
              'Provider returned options outside source/order contract',
            );
          }
          if (input.traversalMode === 'guided') {
            const scoringStartedAt = performance.now();
            const ranked = rankGuidedOptions(options, destinationArticle);
            profile.relevanceScoringMs += performance.now() - scoringStartedAt;
            options = ranked.options;
            frame.candidateOrder = ranked.candidateOrder;
          }
          frame.options = options;
          frame.extractionState = observation.extractionState;
          optionsByNode.set(frame.article.pageId, options);
          currentNode.extractionState = observation.extractionState;
          currentNode.outgoingOptionCount = observation.outgoingOptionCount;
          currentNode.revisionId = observation.revisionId;
          currentNode.retrievedAt = observation.retrievedAt;
          currentNode.observationSource = observation.dataSource;
          currentNode.snapshotVersion = observation.snapshotVersion ?? null;
          metrics.optionsExtracted += options.length;
          recordEvent({
            kind: 'options_extracted',
            nodeId: frame.article.pageId,
            optionCount: observation.outgoingOptionCount,
            extractionState: observation.extractionState,
          });
        } catch (error) {
          applyProviderErrorMetrics(error);
          if (signal.aborted || isAbortError(error)) {
            handleCancellation();
            break;
          }
          const message =
            error instanceof Error
              ? error.message
              : 'Unable to retrieve article links';
          currentNode.status = 'failed';
          currentNode.extractionState = 'failed';
          metrics.retrievalFailures += 1;
          unresolvedFailures = true;
          unresolvedFailureReason ??= message;
          recordEvent({
            kind: 'retrieval_failed',
            nodeId: frame.article.pageId,
            category: errorCategory(error),
            message,
          });
          if (
            error instanceof GraphProviderError &&
            error.code === 'resource_limit'
          ) {
            finish('incomplete', message);
            break;
          }
          stack.pop();
          if (stack.length > 0) {
            const parentFrame = stack[stack.length - 1];
            if (parentFrame) {
              const parentNode = nodesById.get(parentFrame.article.pageId);
              if (parentNode) parentNode.status = 'active';
              metrics.failedBranchReturns += 1;
              recordEvent({
                kind: 'branch_returned',
                fromNodeId: frame.article.pageId,
                toNodeId: parentFrame.article.pageId,
                reason: 'retrieval_failed',
              });
            }
          }
          if (await yieldIfNeeded()) break;
          continue;
        }
      }

      const optionCursor = frame.nextOptionIndex;
      const optionIndex = frame.candidateOrder?.[optionCursor] ?? optionCursor;
      const option = frame.options[optionIndex];
      if (option) {
        frame.nextOptionIndex += 1;
        metrics.linksExamined += 1;
        recordEvent({
          kind: 'link_considered',
          nodeId: frame.article.pageId,
          optionId: option.optionId,
          orderIndex: option.orderIndex,
          ...(option.relevance
            ? { guidedOrder: option.relevance.guidedOrder }
            : {}),
        });
        if (await yieldIfNeeded()) break;

        let destinationId = option.targetPageId;
        let resolvedDestination: ArticleIdentity | null = null;
        if (destinationId === null) {
          try {
            let resolution = frame.resolutions?.get(optionIndex);
            if (
              !resolution &&
              provider.resolveArticles &&
              provider.kind !== 'hybrid'
            ) {
              // Direct providers can batch cheaply. Hybrid batches would also
              // probe every candidate in Kiwix before DFS reaches that option.
              await preResolveOptions(frame, optionCursor);
              resolution = frame.resolutions?.get(optionIndex);
            }
            const resolved = resolution
              ? resolution.identity
                ? resolution.identity
                : (() => {
                    throw new GraphProviderError(
                      resolution.error.code,
                      resolution.error.message,
                    );
                  })()
              : applyProviderResult(
                  await provider.resolveArticle(option.targetReference, signal),
                );
            if (signal.aborted) {
              handleCancellation();
              break;
            }
            resolvedDestination = resolved;
            destinationId = resolved.pageId;
            option.targetPageId = destinationId;
            option.redirectChain = [...resolved.redirectChain];
          } catch (error) {
            applyProviderErrorMetrics(error);
            if (signal.aborted || isAbortError(error)) {
              handleCancellation();
              break;
            }
            const message =
              error instanceof Error
                ? error.message
                : 'Unable to resolve link destination';
            if (
              error instanceof GraphProviderError &&
              (error.code === 'missing_article' ||
                error.code === 'invalid_reference')
            ) {
              setOptionStatus(
                frame.article.pageId,
                option.optionId,
                'target_missing',
                message,
              );
              recordEvent({
                kind: 'link_skipped',
                nodeId: frame.article.pageId,
                optionId: option.optionId,
                reason: message,
              });
            } else {
              setOptionStatus(
                frame.article.pageId,
                option.optionId,
                'retrieval_failed',
                message,
              );
              metrics.retrievalFailures += 1;
              unresolvedFailures = true;
              unresolvedFailureReason ??= message;
              recordEvent({
                kind: 'retrieval_failed',
                nodeId: frame.article.pageId,
                category: errorCategory(error),
                message,
              });
              if (
                error instanceof GraphProviderError &&
                error.code === 'resource_limit'
              ) {
                finish('incomplete', message);
                break;
              }
            }
            continue;
          }
        }

        if (destinationId === destinationArticle.pageId) {
          if (visitedPageIds.has(destinationId)) {
            setOptionStatus(
              frame.article.pageId,
              option.optionId,
              'already_visited',
            );
            recordEvent({
              kind: 'link_skipped',
              nodeId: frame.article.pageId,
              optionId: option.optionId,
              reason: 'Canonical article was already visited',
            });
            continue;
          }
          if (visitedPageIds.size >= input.maxArticles) {
            setOptionStatus(
              frame.article.pageId,
              option.optionId,
              'budget_blocked',
            );
            finish(
              'limit_reached',
              `Destination not found within ${input.maxArticles} article visits`,
            );
            break;
          }
          setOptionStatus(frame.article.pageId, option.optionId, 'child_visit');
          const targetIdentity = resolvedDestination ?? destinationArticle;
          addVisitedNode(
            targetIdentity,
            frame.article.pageId,
            option,
            frame.article.pageId === rootArticle.pageId
              ? 1
              : currentNode.depth + 1,
          );
          nodesById.get(targetIdentity.pageId)!.status = 'target';
          const path = reconstructPath(
            rootArticle,
            targetIdentity,
            nodesById,
            optionsByNode,
            parentLinks,
            provider.kind,
          );
          finish('found');
          return result(path);
        }

        if (destinationId === null) {
          finish('incomplete', 'Provider did not resolve the observed link');
          break;
        }

        if (visitedPageIds.has(destinationId)) {
          setOptionStatus(
            frame.article.pageId,
            option.optionId,
            'already_visited',
          );
          recordEvent({
            kind: 'link_skipped',
            nodeId: frame.article.pageId,
            optionId: option.optionId,
            reason: 'Canonical article was already visited',
          });
          continue;
        }
        if (visitedPageIds.size >= input.maxArticles) {
          setOptionStatus(
            frame.article.pageId,
            option.optionId,
            'budget_blocked',
          );
          finish(
            'limit_reached',
            `Destination not found within ${input.maxArticles} article visits`,
          );
          break;
        }

        let destination: ArticleIdentity;
        try {
          destination =
            resolvedDestination ??
            applyProviderResult(
              await provider.resolveArticle(option.targetReference, signal),
            );
        } catch (error) {
          applyProviderErrorMetrics(error);
          if (signal.aborted || isAbortError(error)) {
            handleCancellation();
            break;
          }
          const message =
            error instanceof Error
              ? error.message
              : 'Unable to resolve link destination';
          if (
            error instanceof GraphProviderError &&
            (error.code === 'missing_article' ||
              error.code === 'invalid_reference')
          ) {
            setOptionStatus(
              frame.article.pageId,
              option.optionId,
              'target_missing',
              message,
            );
            recordEvent({
              kind: 'link_skipped',
              nodeId: frame.article.pageId,
              optionId: option.optionId,
              reason: message,
            });
          } else {
            setOptionStatus(
              frame.article.pageId,
              option.optionId,
              'retrieval_failed',
              message,
            );
            metrics.retrievalFailures += 1;
            unresolvedFailures = true;
            unresolvedFailureReason ??= message;
            recordEvent({
              kind: 'retrieval_failed',
              nodeId: frame.article.pageId,
              category: errorCategory(error),
              message,
            });
            if (
              error instanceof GraphProviderError &&
              error.code === 'resource_limit'
            ) {
              finish('incomplete', message);
              break;
            }
          }
          continue;
        }
        if (signal.aborted) {
          handleCancellation();
          break;
        }
        if (visitedPageIds.has(destination.pageId)) {
          setOptionStatus(
            frame.article.pageId,
            option.optionId,
            'already_visited',
          );
          recordEvent({
            kind: 'link_skipped',
            nodeId: frame.article.pageId,
            optionId: option.optionId,
            reason: 'Canonical article was already visited',
          });
          continue;
        }

        option.targetPageId = destination.pageId;
        option.redirectChain = [...destination.redirectChain];
        setOptionStatus(frame.article.pageId, option.optionId, 'child_visit');
        addVisitedNode(
          destination,
          frame.article.pageId,
          option,
          currentNode.depth + 1,
        );
        if (await yieldIfNeeded()) break;
        continue;
      }

      const complete = frame.extractionState === 'complete';
      currentNode.status = complete ? 'exhausted' : 'failed';
      if (!complete) unresolvedFailures = true;
      stack.pop();
      const parentFrame = stack[stack.length - 1];
      if (parentFrame) {
        const parentNode = nodesById.get(parentFrame.article.pageId);
        if (parentNode) parentNode.status = 'active';
        if (complete) {
          metrics.normalBacktracks += 1;
          recordEvent({
            kind: 'branch_returned',
            fromNodeId: frame.article.pageId,
            toNodeId: parentFrame.article.pageId,
            reason: 'exhausted',
          });
        } else {
          metrics.failedBranchReturns += 1;
          recordEvent({
            kind: 'branch_returned',
            fromNodeId: frame.article.pageId,
            toNodeId: parentFrame.article.pageId,
            reason: 'partial_extraction',
          });
        }
      }
      if (await yieldIfNeeded()) break;
    }

    if (terminalStatus === null) {
      if (unresolvedFailures)
        finish(
          'incomplete',
          unresolvedFailureReason
            ? `One or more branches could not be fully inspected. First failure: ${unresolvedFailureReason}`
            : 'One or more branches could not be fully inspected',
        );
      else
        finish(
          'search_exhausted',
          'All observed eligible branches were exhausted',
        );
    }
    return result();
  } catch (error) {
    if (signal.aborted || isAbortError(error)) handleCancellation();
    else
      finish(
        'incomplete',
        error instanceof Error ? error.message : 'Unexpected traversal error',
      );
    return result();
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

function reconstructPath(
  source: ArticleIdentity,
  target: ArticleIdentity,
  nodesById: Map<string, ArticleNode>,
  optionsByNode: Map<string, LinkOption[]>,
  parentLinks: Map<string, ParentLink>,
  providerKind: GraphProvider['kind'],
): NavigationPath {
  const reversedSteps: NavigationPath['steps'] = [];
  let currentId = target.pageId;
  const seen = new Set<string>();

  while (currentId !== source.pageId) {
    if (seen.has(currentId))
      throw new Error('Cycle found in recorded DFS parent chain');
    seen.add(currentId);
    const node = nodesById.get(currentId);
    const parent = parentLinks.get(currentId);
    if (!node || !parent)
      throw new Error('Found path has a missing parent or incoming option');
    const parentNode = nodesById.get(parent.parentId);
    const option = optionsByNode
      .get(parent.parentId)
      ?.find((candidate) => candidate.optionId === parent.optionId);
    if (
      !parentNode ||
      !option ||
      option.sourceId !== parent.parentId ||
      option.targetPageId !== currentId ||
      option.status !== 'child_visit'
    ) {
      throw new Error(
        'Found path transition is not supported by its recorded hyperlink evidence',
      );
    }

    reversedSteps.push({
      position: 0,
      from: parentNode.article,
      optionId: option.optionId,
      observedLabel: option.observedLabel,
      originalHref: option.originalHref,
      safeClickUrl: option.safeClickUrl,
      context: option.context,
      next: node.article,
      redirectChain: [...option.redirectChain],
      ...(parentNode.observationSource
        ? { observationSource: parentNode.observationSource }
        : {}),
      snapshotVersion: parentNode.snapshotVersion ?? null,
    });
    currentId = parent.parentId;
  }

  const steps = reversedSteps
    .reverse()
    .map((step, index) => ({ ...step, position: index + 1 }));
  return NavigationPathSchema.parse({
    status: 'found',
    source,
    target,
    steps,
    pathClickCount: steps.length,
    providerKind,
  });
}
