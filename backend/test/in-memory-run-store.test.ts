import { describe, expect, it } from 'vitest';
import {
  emptySearchProfile,
  SearchInputSchema,
  type ArticleIdentity,
  type ArticleNode,
  type LinkOption,
  type SearchMetrics,
  type TraversalEvent,
} from '@wikipath/shared';
import { runDepthFirstSearch, type DfsResult } from '../src/algorithms/dfs.js';
import {
  FixtureProvider,
  type FixtureArticle,
} from '../src/providers/fixture-provider.js';
import {
  InMemoryRunStore,
  RunStoreError,
} from '../src/services/in-memory-run-store.js';

const operationalLimits = {
  maxRequests: 10,
  requestTimeoutMs: 1_000,
  minRequestIntervalMs: 0,
  maxRunDurationMs: 10_000,
  maxResponseBytes: 10_000,
};
const zeroMetrics: SearchMetrics = {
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
};

function identity(pageId: string, title: string): ArticleIdentity {
  const path = encodeURIComponent(title.replaceAll(' ', '_'));
  return {
    pageId,
    title,
    canonicalUrl: `https://en.wikipedia.org/wiki/${path}`,
    namespace: 0,
    requestedReference: title,
    redirectChain: [],
  };
}

function article(
  title: string,
  links: Array<[string, string]> = [],
): FixtureArticle {
  const articleIdentity = identity(title.toLowerCase(), title);
  const options: LinkOption[] = links.map(
    ([targetId, targetTitle], orderIndex) => ({
      optionId: `${articleIdentity.pageId}:${orderIndex}`,
      sourceId: articleIdentity.pageId,
      orderIndex,
      originalHref: `/wiki/${encodeURIComponent(targetTitle.replaceAll(' ', '_'))}`,
      safeClickUrl: identity(targetId, targetTitle).canonicalUrl,
      observedLabel: `link to ${targetTitle}`,
      context: null,
      targetReference: targetTitle,
      targetPageId: targetId,
      redirectChain: [],
      status: 'pending',
    }),
  );
  return { identity: articleIdentity, options };
}

async function makeResult(jobId: string, sourceLinks = 3): Promise<DfsResult> {
  const rootLinks = (
    [
      ['branch', 'Branch'],
      ['other', 'Other'],
      ['filler', 'Filler'],
    ] as Array<[string, string]>
  ).slice(0, sourceLinks);
  const provider = new FixtureProvider([
    article('Source', rootLinks),
    article('Branch', [['target', 'Target']]),
    article('Other'),
    article('Filler'),
    article('Target'),
  ]);
  return runDepthFirstSearch(
    provider,
    SearchInputSchema.parse({
      sourceUrl: identity('s', 'Source').canonicalUrl,
      targetUrl: identity('t', 'Target').canonicalUrl,
      maxArticles: 4,
    }),
    { jobId },
  );
}

function job(jobId: string) {
  const now = '2026-12-19T10:00:00.000Z';
  return {
    jobId,
    source: null,
    target: null,
    requestedArticleBudget: 4,
    operationalLimits,
    providerKind: 'fixture' as const,
    settingsStatus: 'not_applicable' as const,
    state: 'validating' as const,
    createdAt: now,
    updatedAt: now,
    terminalReason: null,
    profile: emptySearchProfile(),
    metrics: zeroMetrics,
    rootId: null,
    resultAvailable: false,
  };
}

function event(jobId: string, sequence: number, operation = 'fixture') {
  return {
    jobId,
    sequence,
    observedAt: '2026-12-19T10:00:01.000Z',
    metrics: zeroMetrics,
    kind: 'provider_wait' as const,
    operation,
  } satisfies TraversalEvent;
}

describe('InMemoryRunStore', () => {
  it('enforces owner isolation and retains terminal result evidence', async () => {
    const store = new InMemoryRunStore();
    store.create(job('run-owner'), 'session-a');
    await expect(() => store.get('run-owner', 'session-b')).toThrow(
      RunStoreError,
    );
    const result = await makeResult('run-owner');
    for (const item of result.events) {
      expect(store.appendEvent('run-owner', 'session-a', item)).toBe(true);
    }
    store.saveResult('run-owner', 'session-a', result);
    const snapshot = store.get('run-owner', 'session-a');
    expect(snapshot.job.state).toBe('found');
    expect(snapshot.job.resultAvailable).toBe(true);
    expect(snapshot.result?.path?.pathClickCount).toBe(2);
    expect(snapshot.events.map((item) => item.sequence)).toEqual(
      result.events.map((item) => item.sequence),
    );
    expect(store.bytesUsed).toBeGreaterThan(0);
  });

  it('pages nodes and options in stable order with opaque cursors', async () => {
    const store = new InMemoryRunStore();
    store.create(job('run-pages'), 'session-a');
    store.saveResult('run-pages', 'session-a', await makeResult('run-pages'));

    const firstNodes = store.page<ArticleNode>(
      'run-pages',
      'session-a',
      'nodes',
      {
        limit: 2,
      },
    );
    expect(firstNodes.items.map((node) => node.nodeId)).toEqual([
      'source',
      'branch',
    ]);
    expect(firstNodes.nextCursor).toBeTruthy();
    const secondNodes = store.page<ArticleNode>(
      'run-pages',
      'session-a',
      'nodes',
      {
        ...(firstNodes.nextCursor ? { cursor: firstNodes.nextCursor } : {}),
        limit: 2,
      },
    );
    expect(secondNodes.items.map((node) => node.nodeId)).toEqual(['target']);

    const firstOptions = store.page<LinkOption>(
      'run-pages',
      'session-a',
      'options',
      {
        nodeId: 'source',
        limit: 1,
      },
    );
    const secondOptions = store.page<LinkOption>(
      'run-pages',
      'session-a',
      'options',
      {
        nodeId: 'source',
        ...(firstOptions.nextCursor ? { cursor: firstOptions.nextCursor } : {}),
        limit: 2,
      },
    );
    expect(
      [...firstOptions.items, ...secondOptions.items].map(
        (item) => item.orderIndex,
      ),
    ).toEqual([0, 1, 2]);
  });

  it('keeps entered nodes and ordered backtracking events when full result data is unavailable', async () => {
    const store = new InMemoryRunStore();
    store.create(job('run-partial'), 'session-a');
    const result = await makeResult('run-partial');
    for (const item of result.events) {
      expect(store.appendEvent('run-partial', 'session-a', item)).toBe(true);
    }
    store.markIncomplete(
      'run-partial',
      'session-a',
      result.metrics,
      'Search time limit reached after 180 seconds',
      result.profile,
    );

    const nodes = store.page<ArticleNode>('run-partial', 'session-a', 'nodes', {
      limit: 10,
    });
    const history = store.page<TraversalEvent>(
      'run-partial',
      'session-a',
      'events',
      { limit: 100 },
    );
    expect(nodes.totalCount).toBe(result.metrics.uniqueVisits);
    expect(nodes.items.map((node) => node.nodeId)).toEqual(
      result.visitSequence,
    );
    expect(
      history.items.filter((item) => item.kind === 'branch_returned'),
    ).toHaveLength(result.metrics.normalBacktracks);
    expect(store.getJob('run-partial', 'session-a')).toMatchObject({
      state: 'incomplete',
      resultAvailable: true,
      terminalReason: 'Search time limit reached after 180 seconds',
    });
  });

  it('retains a coherent event prefix when the record cap is reached', () => {
    const store = new InMemoryRunStore({
      maxRecordBytes: 2_000,
      maxTotalBytes: 3_000,
    });
    store.create(job('run-cap'), 'session-a');
    expect(store.appendEvent('run-cap', 'session-a', event('run-cap', 1))).toBe(
      true,
    );
    expect(
      store.appendEvent(
        'run-cap',
        'session-a',
        event('run-cap', 2, 'x'.repeat(4_000)),
      ),
    ).toBe(false);
    const snapshot = store.get('run-cap', 'session-a');
    expect(snapshot.events.map((item) => item.sequence)).toEqual([1]);
    expect(snapshot.job.state).toBe('running');
    expect(store.bytesUsed).toBeLessThanOrEqual(3_000);
  });

  it('accounts appended event bytes exactly while retaining the same cap', () => {
    const store = new InMemoryRunStore({
      maxRecordBytes: 2_000_000,
      maxTotalBytes: 2_000_000,
    });
    store.create(job('run-accounting'), 'session-a');
    const eventCount = 1_000;
    for (let sequence = 1; sequence <= eventCount; sequence += 1) {
      expect(
        store.appendEvent(
          'run-accounting',
          'session-a',
          event('run-accounting', sequence),
        ),
      ).toBe(true);
    }

    const snapshot = store.get('run-accounting', 'session-a');
    const exactSerializedRecord = Buffer.byteLength(
      JSON.stringify({
        ownerId: 'session-a',
        job: snapshot.job,
        events: snapshot.events,
        result: null,
        partialNodes: [],
        version: eventCount + 1,
        expiresAt: null,
      }),
    );
    expect(store.bytesUsed).toBe(exactSerializedRecord);
  });

  it('accounts partial-node insertions and replacements exactly after each event', async () => {
    const store = new InMemoryRunStore({
      maxRecordBytes: 2_000_000,
      maxTotalBytes: 2_000_000,
    });
    store.create(job('run-partial-bytes'), 'session-a');
    const result = await makeResult('run-partial-bytes');

    for (const item of result.events) {
      expect(store.appendEvent('run-partial-bytes', 'session-a', item)).toBe(
        true,
      );
      const snapshot = store.get('run-partial-bytes', 'session-a');
      const partialNodes = store.page<ArticleNode>(
        'run-partial-bytes',
        'session-a',
        'nodes',
        { limit: 100 },
      ).items;
      const exactBytes = Buffer.byteLength(
        JSON.stringify({
          ownerId: 'session-a',
          job: snapshot.job,
          events: snapshot.events,
          result: null,
          partialNodes,
          version: snapshot.events.length + 1,
          expiresAt: null,
        }),
      );
      expect(store.bytesUsed).toBe(exactBytes);
    }
  });

  it('expires only terminal records and returns explicit expired errors', async () => {
    let now = Date.parse('2026-12-19T10:00:00.000Z');
    const store = new InMemoryRunStore({ retentionMs: 100, now: () => now });
    store.create(job('run-expiry'), 'session-a');
    now += 1_000;
    store.cleanup();
    expect(store.get('run-expiry', 'session-a').job.state).toBe('validating');

    store.saveResult('run-expiry', 'session-a', await makeResult('run-expiry'));
    now += 101;
    store.cleanup();
    expect(() => store.get('run-expiry', 'session-a')).toThrowError(
      expect.objectContaining({ code: 'expired' }),
    );
    expect(store.size).toBe(0);
    expect(store.bytesUsed).toBe(0);
  });

  it('does not silently evict active jobs when job capacity is reached', () => {
    const store = new InMemoryRunStore({ maxJobs: 1 });
    store.create(job('active'), 'session-a');
    expect(() => store.create(job('next'), 'session-b')).toThrowError(
      expect.objectContaining({ code: 'resource_limit' }),
    );
    expect(store.get('active', 'session-a').job.jobId).toBe('active');
  });

  it('rejects invalid and cross-run cursors without shifting page order', async () => {
    const store = new InMemoryRunStore();
    store.create(job('run-cursor'), 'session-a');
    store.saveResult('run-cursor', 'session-a', await makeResult('run-cursor'));
    const page = store.page<ArticleNode>('run-cursor', 'session-a', 'nodes', {
      limit: 1,
    });
    expect(() =>
      store.page<LinkOption>('run-cursor', 'session-a', 'options', {
        nodeId: 'source',
        ...(page.nextCursor ? { cursor: page.nextCursor } : {}),
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid_cursor' }));
    expect(() =>
      store.page<ArticleNode>('run-cursor', 'session-a', 'nodes', {
        cursor: 'unsafe',
      }),
    ).toThrowError(expect.objectContaining({ code: 'invalid_cursor' }));
    expect(() =>
      store.page<ArticleNode>('run-cursor', 'session-a', 'nodes', {
        limit: 201,
      }),
    ).toThrowError(expect.objectContaining({ code: 'resource_limit' }));
  });
});
