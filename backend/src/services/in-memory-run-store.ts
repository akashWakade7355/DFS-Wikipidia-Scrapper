import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import {
  SearchJobSchema,
  TraversalEventSchema,
  ArticleNodeSchema,
  type SearchJob,
  type TraversalEvent,
  type ArticleNode,
  type NavigationPath,
} from '@wikipath/shared';
import type { DfsResult } from '../algorithms/dfs.js';

export type RunStoreErrorCode =
  | 'not_found'
  | 'expired'
  | 'forbidden'
  | 'resource_limit'
  | 'invalid_cursor'
  | 'conflict';

export class RunStoreError extends Error {
  constructor(
    readonly code: RunStoreErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'RunStoreError';
  }
}

interface StoredRun {
  ownerId: string;
  job: SearchJob;
  events: TraversalEvent[];
  partialNodes: Map<string, ArticleNode>;
  result: Omit<DfsResult, 'events'> | null;
  version: number;
  expiresAt: number | null;
  byteLength: number;
}

export interface RunStoreOptions {
  maxJobs?: number;
  maxRecordBytes?: number;
  maxTotalBytes?: number;
  retentionMs?: number;
  maxPageSize?: number;
  now?: () => number;
}

export interface StoredRunSnapshot {
  job: SearchJob;
  events: TraversalEvent[];
  result: DfsResult | null;
}

export type StoredPathSummary = Omit<NavigationPath, 'steps'>;

export interface RunPage<T> {
  items: T[];
  nextCursor: string | null;
  totalCount: number;
}

export interface EventWindow {
  items: TraversalEvent[];
  lastSequence: number;
  hasMore: boolean;
}

export type RunCollection = 'nodes' | 'events' | 'path' | 'options';

interface CursorPayload {
  jobId: string;
  collection: RunCollection;
  nodeId: string | null;
  offset: number;
  version: number;
}

function serializedBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), 'utf8');
}

function terminalState(job: SearchJob): boolean {
  return !['validating', 'running'].includes(job.state);
}

function decodeCursor(value: string, secret: Uint8Array): CursorPayload {
  try {
    const [payload, signature] = value.split('.');
    if (!payload || !signature) throw new Error('Invalid cursor signature');
    const expected = createHmac('sha256', secret).update(payload).digest();
    const received = Buffer.from(signature, 'base64url');
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      throw new Error('Invalid cursor signature');
    }
    const parsed: unknown = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    );
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('jobId' in parsed) ||
      !('collection' in parsed) ||
      !('nodeId' in parsed) ||
      !('offset' in parsed) ||
      !('version' in parsed) ||
      typeof parsed.jobId !== 'string' ||
      !['nodes', 'events', 'path', 'options'].includes(
        String(parsed.collection),
      ) ||
      !(typeof parsed.nodeId === 'string' || parsed.nodeId === null) ||
      typeof parsed.offset !== 'number' ||
      !Number.isInteger(parsed.offset) ||
      parsed.offset < 0 ||
      typeof parsed.version !== 'number' ||
      !Number.isInteger(parsed.version)
    ) {
      throw new Error('Invalid cursor shape');
    }
    return parsed as CursorPayload;
  } catch {
    throw new RunStoreError('invalid_cursor', 'The page cursor is invalid');
  }
}

function encodeCursor(cursor: CursorPayload, secret: Uint8Array): string {
  const payload = Buffer.from(JSON.stringify(cursor)).toString('base64url');
  const signature = createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

export class InMemoryRunStore {
  private readonly records = new Map<string, StoredRun>();
  private readonly expiredIds = new Set<string>();
  private readonly cursorSecret = randomBytes(32);
  private readonly options: Required<RunStoreOptions>;
  private totalBytes = 0;

  constructor(options: RunStoreOptions = {}) {
    this.options = {
      maxJobs: options.maxJobs ?? 20,
      maxRecordBytes: options.maxRecordBytes ?? 8_000_000,
      maxTotalBytes: options.maxTotalBytes ?? 32_000_000,
      retentionMs: options.retentionMs ?? 60 * 60_000,
      maxPageSize: options.maxPageSize ?? 200,
      now: options.now ?? Date.now,
    };
  }

  create(jobInput: SearchJob, ownerId: string): StoredRunSnapshot {
    this.purgeExpired();
    const job = SearchJobSchema.parse(jobInput);
    if (!ownerId.trim()) {
      throw new RunStoreError('forbidden', 'A run owner is required');
    }
    if (this.records.has(job.jobId)) {
      throw new RunStoreError('conflict', 'The run ID already exists');
    }
    if (this.records.size >= this.options.maxJobs) {
      throw new RunStoreError(
        'resource_limit',
        'The in-memory run limit has been reached',
      );
    }

    const record: StoredRun = {
      ownerId,
      job,
      events: [],
      partialNodes: new Map(),
      result: null,
      version: 1,
      expiresAt: null,
      byteLength: 0,
    };
    record.byteLength = this.measure(record);
    this.ensureCapacity(record.byteLength);
    this.records.set(job.jobId, record);
    this.totalBytes += record.byteLength;
    return this.snapshot(record);
  }

  get(jobId: string, ownerId: string): StoredRunSnapshot {
    const record = this.requireRecord(jobId, ownerId);
    return this.snapshot(record);
  }

  getJob(jobId: string, ownerId: string): SearchJob {
    return structuredClone(this.requireRecord(jobId, ownerId).job);
  }

  getPathSummary(jobId: string, ownerId: string): StoredPathSummary | null {
    const record = this.requireRecord(jobId, ownerId);
    const path = record.result?.path;
    if (!path) return null;
    return structuredClone({
      status: path.status,
      source: path.source,
      target: path.target,
      pathClickCount: path.pathClickCount,
      providerKind: path.providerKind,
    });
  }

  getLatestEventSequence(jobId: string, ownerId: string): number {
    return this.requireRecord(jobId, ownerId).events.at(-1)?.sequence ?? 0;
  }

  readEventWindow(
    jobId: string,
    ownerId: string,
    afterSequence: number,
    throughSequence: number,
    limit = 200,
  ): EventWindow {
    const record = this.requireRecord(jobId, ownerId);
    if (
      !Number.isInteger(afterSequence) ||
      afterSequence < 0 ||
      !Number.isInteger(throughSequence) ||
      throughSequence < afterSequence ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > this.options.maxPageSize
    ) {
      throw new RunStoreError(
        'invalid_cursor',
        'The event replay window is invalid',
      );
    }
    const available = record.events.filter(
      (event) =>
        event.sequence > afterSequence && event.sequence <= throughSequence,
    );
    const items = available.slice(0, limit);
    const lastSequence = items.at(-1)?.sequence ?? afterSequence;
    return {
      items: structuredClone(items),
      lastSequence,
      hasMore: available.length > items.length,
    };
  }

  appendEvent(
    jobId: string,
    ownerId: string,
    eventInput: TraversalEvent,
  ): boolean {
    const record = this.requireRecord(jobId, ownerId);
    if (terminalState(record.job)) return false;
    const event = TraversalEventSchema.parse(eventInput);
    const lastSequence = record.events.at(-1)?.sequence ?? 0;
    if (event.jobId !== jobId || event.sequence !== lastSequence + 1) {
      throw new RunStoreError(
        'conflict',
        'Run events must have consecutive sequence numbers',
      );
    }

    const nextJob: SearchJob = {
      ...record.job,
      state: record.job.state === 'validating' ? 'running' : record.job.state,
      updatedAt: event.observedAt,
      metrics: event.metrics,
      terminalReason:
        event.kind === 'run_finished'
          ? event.reason
          : record.job.terminalReason,
      profile:
        event.kind === 'run_finished' ? event.profile : record.job.profile,
      resultAvailable:
        record.job.resultAvailable || event.kind === 'node_entered',
      rootId:
        record.job.rootId ??
        (event.kind === 'node_entered' && event.parentId === null
          ? event.nodeId
          : null),
    };
    const parsedJob = SearchJobSchema.parse(nextJob);
    const nextVersion = record.version + 1;
    const nodeChanges = this.partialNodeChanges(record.partialNodes, event);
    const nextBytes =
      record.byteLength +
      serializedBytes(event) +
      (record.events.length > 0 ? 1 : 0) +
      serializedBytes(parsedJob) -
      serializedBytes(record.job) +
      serializedBytes(nextVersion) -
      serializedBytes(record.version) +
      nodeChanges.byteDelta;
    const finalizationReserve = Math.min(
      512,
      Math.floor(this.options.maxRecordBytes / 4),
    );
    if (
      nextBytes > this.options.maxRecordBytes - finalizationReserve ||
      this.totalBytes - record.byteLength + nextBytes >
        this.options.maxTotalBytes - finalizationReserve
    ) {
      return false;
    }
    const previousBytes = record.byteLength;
    record.events.push(event);
    for (const [nodeId, node] of nodeChanges.entries) {
      record.partialNodes.set(nodeId, node);
    }
    record.job = parsedJob;
    record.version = nextVersion;
    record.byteLength = nextBytes;
    this.totalBytes += nextBytes - previousBytes;
    return true;
  }

  saveResult(jobId: string, ownerId: string, resultInput: DfsResult): void {
    const record = this.requireRecord(jobId, ownerId);
    if (terminalState(record.job)) {
      throw new RunStoreError('conflict', 'A terminal run result is immutable');
    }
    if (resultInput.jobId !== jobId) {
      throw new RunStoreError(
        'conflict',
        'The result belongs to a different run',
      );
    }
    const result = structuredClone(resultInput);
    const { events: resultEvents, ...compactResult } = result;
    const events = record.events.length > 0 ? record.events : resultEvents;
    const job = SearchJobSchema.parse({
      ...record.job,
      source: result.source,
      target: result.target,
      state: result.status,
      updatedAt: new Date(this.options.now()).toISOString(),
      metrics: result.metrics,
      profile: result.profile,
      terminalReason: result.reason,
      rootId: result.nodes[0]?.nodeId ?? record.job.rootId,
      resultAvailable: result.nodes.length > 0,
    });
    const next: StoredRun = {
      ...record,
      partialNodes: new Map(),
      job,
      events,
      result: compactResult,
      version: record.version + 1,
      expiresAt: this.options.now() + this.options.retentionMs,
      byteLength: 0,
    };
    next.byteLength = this.measure(next);
    this.ensureCapacity(next.byteLength, record.byteLength);
    this.replaceRecord(record, next, next.byteLength);
  }

  markIncomplete(
    jobId: string,
    ownerId: string,
    metrics: SearchJob['metrics'],
    reason = 'Run evidence exceeded the in-memory storage limit',
    profile?: SearchJob['profile'],
  ): void {
    const record = this.requireRecord(jobId, ownerId);
    if (terminalState(record.job)) {
      throw new RunStoreError('conflict', 'A terminal run result is immutable');
    }
    const next: StoredRun = {
      ...record,
      job: SearchJobSchema.parse({
        ...record.job,
        state: 'incomplete',
        updatedAt: new Date(this.options.now()).toISOString(),
        metrics,
        terminalReason: reason,
        ...(profile ? { profile } : {}),
        resultAvailable: record.partialNodes.size > 0,
      }),
      result: null,
      version: record.version + 1,
      expiresAt: this.options.now() + this.options.retentionMs,
      byteLength: 0,
    };
    next.byteLength = this.measure(next);
    this.ensureCapacity(next.byteLength, record.byteLength);
    this.replaceRecord(record, next, next.byteLength);
  }

  page<T = unknown>(
    jobId: string,
    ownerId: string,
    collection: RunCollection,
    options: {
      cursor?: string | undefined;
      limit?: number | undefined;
      nodeId?: string | undefined;
    } = {},
  ) {
    const record = this.requireRecord(jobId, ownerId);
    const limit = options.limit ?? 50;
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > this.options.maxPageSize
    ) {
      throw new RunStoreError(
        'resource_limit',
        `Page size must be between 1 and ${this.options.maxPageSize}`,
      );
    }

    let offset = 0;
    if (options.cursor) {
      const cursor = decodeCursor(options.cursor, this.cursorSecret);
      if (
        cursor.jobId !== jobId ||
        cursor.collection !== collection ||
        cursor.nodeId !== (options.nodeId ?? null)
      ) {
        throw new RunStoreError(
          'invalid_cursor',
          'The cursor does not match this run snapshot',
        );
      }
      offset = cursor.offset;
    }

    const items = this.getCollection<T>(record, collection, options.nodeId);
    const page = items.slice(offset, offset + limit);
    const nextOffset = offset + page.length;
    const nextCursor =
      nextOffset < items.length
        ? encodeCursor(
            {
              jobId,
              collection,
              nodeId: options.nodeId ?? null,
              offset: nextOffset,
              version: record.version,
            },
            this.cursorSecret,
          )
        : null;
    return z
      .object({
        items: z.array(z.unknown()),
        nextCursor: z.string().min(1).nullable(),
        totalCount: z.number().int().nonnegative(),
      })
      .parse({
        items: page,
        nextCursor,
        totalCount: items.length,
      }) as RunPage<T>;
  }

  cleanup(): void {
    this.purgeExpired();
  }

  get size(): number {
    return this.records.size;
  }

  get bytesUsed(): number {
    return this.totalBytes;
  }

  private getCollection<T>(
    record: StoredRun,
    collection: RunCollection,
    nodeId?: string,
  ): T[] {
    if (collection === 'events') return record.events as T[];
    if (collection === 'nodes') {
      return (record.result?.nodes ?? [...record.partialNodes.values()]) as T[];
    }
    if (collection === 'path') {
      const path = record.result?.path;
      return (path ? path.steps : []) as T[];
    }
    if (!nodeId) {
      throw new RunStoreError(
        'invalid_cursor',
        'A node ID is required to page its options',
      );
    }
    const options = record.result?.optionsByNode[nodeId];
    if (!options) {
      throw new RunStoreError(
        'not_found',
        'Options for the article were not found',
      );
    }
    return options as T[];
  }

  private requireRecord(jobId: string, ownerId: string): StoredRun {
    this.purgeExpired();
    const record = this.records.get(jobId);
    if (!record) {
      if (this.expiredIds.has(jobId)) {
        throw new RunStoreError('expired', 'The run has expired');
      }
      throw new RunStoreError('not_found', 'The run was not found');
    }
    if (record.ownerId !== ownerId) {
      throw new RunStoreError(
        'forbidden',
        'The run belongs to another session',
      );
    }
    return record;
  }

  private purgeExpired(): void {
    const now = this.options.now();
    for (const [jobId, record] of this.records) {
      if (record.expiresAt !== null && record.expiresAt <= now) {
        this.totalBytes -= record.byteLength;
        this.records.delete(jobId);
        this.expiredIds.add(jobId);
      }
    }
    while (this.expiredIds.size > 1_000) {
      const oldest = this.expiredIds.values().next().value as
        string | undefined;
      if (!oldest) break;
      this.expiredIds.delete(oldest);
    }
  }

  private ensureCapacity(nextBytes: number, replacingBytes = 0): void {
    if (nextBytes > this.options.maxRecordBytes) {
      throw new RunStoreError(
        'resource_limit',
        'The run record exceeds its configured memory limit',
      );
    }
    if (
      this.totalBytes - replacingBytes + nextBytes >
      this.options.maxTotalBytes
    ) {
      throw new RunStoreError(
        'resource_limit',
        'The in-memory run storage limit has been reached',
      );
    }
  }

  private measure(record: StoredRun): number {
    return serializedBytes({
      ownerId: record.ownerId,
      job: record.job,
      events: record.events,
      result: record.result,
      partialNodes: [...record.partialNodes.values()],
      version: record.version,
      expiresAt: record.expiresAt,
    });
  }

  private replaceRecord(
    oldRecord: StoredRun,
    next: StoredRun,
    bytes: number,
  ): void {
    next.byteLength = bytes;
    this.records.set(next.job.jobId, next);
    this.totalBytes += bytes - oldRecord.byteLength;
  }

  private partialNodeChanges(
    currentNodes: Map<string, ArticleNode>,
    event: TraversalEvent,
  ): { byteDelta: number; entries: Array<[string, ArticleNode]> } {
    let byteDelta = 0;
    const entries: Array<[string, ArticleNode]> = [];
    const replace = (nodeId: string, node: ArticleNode) => {
      const previous = currentNodes.get(nodeId);
      byteDelta +=
        serializedBytes(node) - (previous ? serializedBytes(previous) : 0);
      if (!previous) byteDelta += currentNodes.size > 0 ? 1 : 0;
      entries.push([nodeId, node]);
    };

    if (event.kind === 'node_entered') {
      if (event.parentId) {
        const parent = currentNodes.get(event.parentId);
        if (parent) {
          replace(event.parentId, {
            ...parent,
            status: 'visited',
            childCount: parent.childCount + 1,
          });
        }
      }
      replace(
        event.nodeId,
        ArticleNodeSchema.parse({
          nodeId: event.nodeId,
          article: event.article,
          parentId: event.parentId,
          incomingOptionId: event.incomingOptionId,
          depth: event.depth,
          visitSequence: event.metrics.uniqueVisits,
          status: 'active',
          extractionState: 'uninspected',
          outgoingOptionCount: null,
          childCount: 0,
          revisionId: null,
          retrievedAt: null,
        }),
      );
    } else if (event.kind === 'options_extracted') {
      const node = currentNodes.get(event.nodeId);
      if (node) {
        replace(event.nodeId, {
          ...node,
          extractionState: event.extractionState,
          outgoingOptionCount: event.optionCount,
        });
      }
    } else if (event.kind === 'branch_returned') {
      const node = currentNodes.get(event.fromNodeId);
      if (node) {
        replace(event.fromNodeId, {
          ...node,
          status: event.reason === 'exhausted' ? 'exhausted' : 'failed',
        });
      }
    }
    return { byteDelta, entries };
  }

  private snapshot(record: StoredRun): StoredRunSnapshot {
    const result = record.result
      ? ({
          ...structuredClone(record.result),
          events: structuredClone(record.events),
        } as DfsResult)
      : null;
    return {
      job: structuredClone(record.job),
      events: structuredClone(record.events),
      result,
    };
  }
}
