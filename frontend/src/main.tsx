import {
  StrictMode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArticleNodeSchema,
  OperationalLimitsSchema,
  TraversalEventSchema,
  type ArticleNode as Article,
  type ArticleDataSource,
  type LinkOption,
  type NavigationPath,
  type OperationalLimits,
  type PathUnavailable,
  type SearchJob,
  type TraversalEvent,
  type TraversalMode,
} from '@wikipath/shared';
import {
  getTraversalVisualCue,
  type TraversalVisualCue,
} from './traversal-visual-state';
import { layoutTree } from './tree-layout';
import './style.css';

const API = '/api';
const PAGE_SIZE = 50;
const NODE_WINDOW = 100;
type Page<T> = { items: T[]; nextCursor: string | null; totalCount: number };
type RunResponse = { job: SearchJob };
type ProviderConfiguration = {
  liveEnabled: boolean;
  liveOperationalLimits: OperationalLimits;
  kiwixEnabled: boolean;
  kiwixSnapshotVersion: string | null;
  kiwixUnavailableReason: string | null;
};
type EntryCue = Extract<TraversalVisualCue, { kind: 'entry' }>;
type ReturnCue = Extract<TraversalVisualCue, { kind: 'return' }>;
type OptionCue = Extract<TraversalVisualCue, { kind: 'option' }>;

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', ...init });
  const body: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof body === 'object' &&
      body !== null &&
      'message' in body &&
      typeof body.message === 'string'
        ? body.message
        : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return body as T;
}

function pageUrl(
  base: string,
  cursor: string | null,
  limit = PAGE_SIZE,
): string {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor) query.set('cursor', cursor);
  return `${base}?${query}`;
}

function validArticleUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'en.wikipedia.org' &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.pathname.startsWith('/wiki/') &&
      Boolean(decodeURIComponent(url.pathname.slice(6)).trim()) &&
      [...url.searchParams.keys()].every(
        (key) =>
          key.toLowerCase().startsWith('utm_') ||
          ['fbclid', 'gclid'].includes(key.toLowerCase()),
      )
    );
  } catch {
    return false;
  }
}

function displayState(job: SearchJob): string {
  if (job.state === 'running' || job.state === 'validating') return 'Searching';
  return {
    found: 'Destination found',
    limit_reached: 'Article budget reached',
    search_exhausted: 'Search exhausted',
    incomplete: 'Search incomplete',
    cancelled: 'Search cancelled',
    invalid_input: 'Invalid input',
  }[job.state];
}

function relevanceDescription(option: LinkOption): string {
  const evidence = option.relevance;
  if (!evidence) return '';
  const reasons: string[] = [];
  if (evidence.canonicalIdentityMatch) reasons.push('canonical destination ID');
  else if (evidence.exactTitleMatch)
    reasons.push('exact title; ID checked when resolved');
  if (evidence.titleSimilarity > 0)
    reasons.push(`title similarity ${evidence.titleSimilarity}%`);
  if (evidence.keywordOverlap > 0)
    reasons.push(`keyword overlap ${evidence.keywordOverlap}%`);
  if (evidence.labelSimilarity > 0)
    reasons.push(`label similarity ${evidence.labelSimilarity}%`);
  if (evidence.contextOverlap > 0)
    reasons.push(`context overlap ${evidence.contextOverlap}%`);
  if (reasons.length === 0)
    reasons.push('original link order breaks score ties');
  return reasons.join(' · ');
}

function sourceLabel(source?: ArticleDataSource): string {
  switch (source) {
    case 'kiwix':
      return 'Kiwix local dataset';
    case 'live-wikipedia':
      return 'Live Wikipedia';
    case 'fixture':
      return 'Automated test fixture';
    default:
      return 'Not yet observed';
  }
}

function App() {
  const [sourceUrl, setSourceUrl] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [budget, setBudget] = useState(1000);
  const [traversalMode, setTraversalMode] = useState<TraversalMode>('strict');
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [kiwixEnabled, setKiwixEnabled] = useState(false);
  const [kiwixSnapshotVersion, setKiwixSnapshotVersion] = useState<
    string | null
  >(null);
  const [kiwixUnavailableReason, setKiwixUnavailableReason] = useState<
    string | null
  >(null);
  const [liveConfigurationLoaded, setLiveConfigurationLoaded] = useState(false);
  const [liveOperationalLimits, setLiveOperationalLimits] =
    useState<OperationalLimits | null>(null);
  const [job, setJob] = useState<SearchJob | null>(null);
  const [nodes, setNodes] = useState<Article[]>([]);
  const [treeCursor, setTreeCursor] = useState<string | null>(null);
  const [treeTotal, setTreeTotal] = useState(0);
  const [events, setEvents] = useState<TraversalEvent[]>([]);
  const [path, setPath] = useState<Omit<NavigationPath, 'steps'> | null>(null);
  const [pathUnavailable, setPathUnavailable] =
    useState<PathUnavailable | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [options, setOptions] = useState<LinkOption[]>([]);
  const [optionCursor, setOptionCursor] = useState<string | null>(null);
  const [optionsTotal, setOptionsTotal] = useState(0);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [pathCursor, setPathCursor] = useState<string | null>(null);
  const [pathPage, setPathPage] = useState<NavigationPath['steps']>([]);
  const [pathTotal, setPathTotal] = useState(0);
  const [error, setError] = useState('');
  const [activity, setActivity] = useState('Ready');
  const [connected, setConnected] = useState(true);
  const [busy, setBusy] = useState(false);
  const [optionPage, setOptionPage] = useState(0);
  const [sseGeneration, setSseGeneration] = useState(0);
  const [followCurrent, setFollowCurrent] = useState(false);
  const [hasManuallyMoved, setHasManuallyMoved] = useState(false);
  const [entryCue, setEntryCue] = useState<EntryCue | null>(null);
  const [returnCue, setReturnCue] = useState<ReturnCue | null>(null);
  const [optionCue, setOptionCue] = useState<OptionCue | null>(null);
  const terminal = Boolean(
    job && !['running', 'validating'].includes(job.state),
  );
  const lastSequence = useRef(0);
  const historyJobId = useRef<string | null>(null);
  const returnCueTimer = useRef<number | null>(null);
  const active = job !== null && ['running', 'validating'].includes(job.state);

  useEffect(() => {
    let cancelled = false;
    void request<ProviderConfiguration>(`${API}/health`)
      .then((configuration) => {
        if (cancelled) return;
        const limits = OperationalLimitsSchema.parse(
          configuration.liveOperationalLimits,
        );
        setLiveEnabled(configuration.liveEnabled);
        setKiwixEnabled(configuration.kiwixEnabled);
        setKiwixSnapshotVersion(configuration.kiwixSnapshotVersion);
        setKiwixUnavailableReason(configuration.kiwixUnavailableReason);
        setLiveOperationalLimits(limits);
        setLiveConfigurationLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        setLiveEnabled(false);
        setKiwixEnabled(false);
        setKiwixSnapshotVersion(null);
        setLiveOperationalLimits(null);
        setLiveConfigurationLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshRun = useCallback(async (jobId: string) => {
    const summary = await request<RunResponse>(`${API}/runs/${jobId}`);
    setJob((current) => {
      if (
        current?.jobId === jobId &&
        !['running', 'validating'].includes(current.state) &&
        ['running', 'validating'].includes(summary.job.state)
      ) {
        return {
          ...summary.job,
          state: current.state,
          terminalReason: current.terminalReason,
          profile: current.profile,
        };
      }
      return summary.job;
    });
    const tree = await request<Page<Article> & { state: string }>(
      pageUrl(`${API}/runs/${jobId}/tree`, null, NODE_WINDOW),
    );
    setNodes(tree.items.map((item) => ArticleNodeSchema.parse(item)));
    setTreeCursor(tree.nextCursor);
    setTreeTotal(tree.totalCount);
    if (historyJobId.current !== jobId) {
      const eventPage = await request<Page<TraversalEvent>>(
        pageUrl(`${API}/runs/${jobId}/history`, null, 200),
      );
      const firstEvents = eventPage.items.map((event) =>
        TraversalEventSchema.parse(event),
      );
      setEvents(firstEvents);
      lastSequence.current = firstEvents.at(-1)?.sequence ?? 0;
      setHistoryCursor(eventPage.nextCursor);
      historyJobId.current = jobId;
    }
    if (summary.job.state === 'found') {
      const result = await request<
        Omit<NavigationPath, 'steps'> & {
          steps: Page<NavigationPath['steps'][number]>;
        }
      >(pageUrl(`${API}/runs/${jobId}/path`, null, PAGE_SIZE));
      setPath(result);
      setPathPage(result.steps.items);
      setPathTotal(result.steps.totalCount);
      setPathCursor(result.steps.nextCursor);
      setPathUnavailable(null);
    } else if (!['running', 'validating'].includes(summary.job.state)) {
      try {
        await request(`${API}/runs/${jobId}/path`);
      } catch (caught) {
        setPathUnavailable({
          status: summary.job.state as PathUnavailable['status'],
          reason:
            caught instanceof Error
              ? caught.message
              : 'A verified path is unavailable for this run',
        });
      }
      setPath(null);
      setPathPage([]);
      setPathTotal(0);
    }
  }, []);

  const synchronizeEvents = useCallback(
    async (jobId: string, after: number) => {
      let nextAfter: number | null = after;
      while (nextAfter !== null) {
        const queryString: URLSearchParams = new URLSearchParams({
          after: String(nextAfter),
          limit: '200',
        });
        const historyBatch: {
          items: TraversalEvent[];
          nextSequence: number | null;
          latestSequence: number;
        } = await request(`${API}/runs/${jobId}/history?${queryString}`);
        const pageItems = historyBatch.items.map((event: TraversalEvent) =>
          TraversalEventSchema.parse(event),
        );
        setEvents((current) => {
          const bySequence = new Map<number, TraversalEvent>(
            current.map((event) => [event.sequence, event]),
          );
          pageItems.forEach((event: TraversalEvent) =>
            bySequence.set(event.sequence, event),
          );
          return [...bySequence.values()]
            .sort((left, right) => left.sequence - right.sequence)
            .slice(-1000);
        });
        const latestItem = pageItems.at(-1)?.sequence;
        if (latestItem !== undefined) {
          lastSequence.current = Math.max(lastSequence.current, latestItem);
        }
        nextAfter = historyBatch.nextSequence;
      }
      setConnected(true);
      setActivity('Search updates synchronized');
    },
    [],
  );

  const loadOptions = useCallback(
    async (nodeId: string, cursor: string | null, replace = true) => {
      const page = await request<Page<LinkOption>>(
        pageUrl(
          `${API}/runs/${job?.jobId}/nodes/${encodeURIComponent(nodeId)}/options`,
          cursor,
        ),
      );
      setOptions((previous) =>
        replace ? page.items : [...previous, ...page.items],
      );
      setOptionCursor(page.nextCursor);
      setOptionsTotal(page.totalCount);
      setOptionPage(0);
    },
    [job?.jobId],
  );

  useEffect(() => {
    if (!job || !active) return;
    const source = new EventSource(
      `${API}/runs/${job.jobId}/events?after=${lastSequence.current}`,
      {
        withCredentials: true,
      },
    );
    source.onopen = () => setConnected(true);
    source.onerror = () => {
      setConnected(false);
      setActivity('Reconnecting to run updates…');
    };
    const kinds = [
      'validated',
      'node_entered',
      'options_extracted',
      'link_considered',
      'link_skipped',
      'branch_returned',
      'retrieval_failed',
      'provider_wait',
      'progress',
      'run_finished',
    ];
    const update = (message: MessageEvent<string>) => {
      try {
        const event = TraversalEventSchema.parse(JSON.parse(message.data));
        if (event.sequence <= lastSequence.current) return;
        lastSequence.current = event.sequence;
        setEvents((current) => [...current, event].slice(-1000));
        const cue = getTraversalVisualCue(event);
        if (cue?.kind === 'entry') setEntryCue(cue);
        else if (cue?.kind === 'return') {
          if (returnCueTimer.current !== null) {
            window.clearTimeout(returnCueTimer.current);
          }
          setReturnCue(cue);
          returnCueTimer.current = window.setTimeout(() => {
            setReturnCue(null);
            returnCueTimer.current = null;
          }, 320);
        } else if (cue?.kind === 'option') setOptionCue(cue);
        if (event.kind === 'run_finished' && event.status !== 'found') {
          clearTraversalCues();
        }
        setJob((current) =>
          current
            ? {
                ...current,
                metrics: event.metrics,
                state: event.kind === 'run_finished' ? event.status : 'running',
                ...(event.kind === 'run_finished'
                  ? {
                      terminalReason: event.reason,
                      profile: event.profile,
                    }
                  : {}),
              }
            : current,
        );
        if (event.kind === 'provider_wait')
          setActivity(`Waiting: ${event.operation}`);
        else if (event.kind === 'node_entered')
          setActivity('Following an observed link');
        else if (event.kind === 'options_extracted')
          setActivity('Inspecting article links');
        else if (event.kind === 'branch_returned')
          setActivity('Backtracking to the previous article');
        else if (event.kind === 'retrieval_failed') setActivity(event.message);
        else if (event.kind === 'run_finished') {
          setActivity(
            {
              found: 'Destination found',
              limit_reached: 'Article budget reached',
              search_exhausted: 'Search exhausted',
              incomplete: 'Search incomplete',
              cancelled: 'Search cancelled',
              invalid_input: 'Invalid input',
            }[event.status],
          );
          window.setTimeout(() => {
            void refreshRun(event.jobId).catch((caught: unknown) =>
              setError(
                caught instanceof Error ? caught.message : String(caught),
              ),
            );
          }, 0);
        }
      } catch {
        setConnected(false);
      }
    };
    kinds.forEach((kind) =>
      source.addEventListener(kind, update as EventListener),
    );
    source.addEventListener('sync_required', () => {
      source.close();
      setConnected(false);
      setActivity('Synchronizing recorded search events…');
      void synchronizeEvents(job.jobId, lastSequence.current)
        .then(() => setSseGeneration((generation) => generation + 1))
        .catch((caught: unknown) =>
          setError(caught instanceof Error ? caught.message : String(caught)),
        );
    });
    source.addEventListener('snapshot', (message) => {
      try {
        const snapshot = JSON.parse((message as MessageEvent<string>).data) as {
          job: SearchJob;
        };
        setJob(snapshot.job);
      } catch {
        setConnected(false);
      }
    });
    return () => source.close();
  }, [active, job?.jobId, refreshRun, sseGeneration, synchronizeEvents]);

  useEffect(() => {
    if (!job || nodes.length === 0) return;
    const current = [...events]
      .reverse()
      .find((event) => event.kind === 'progress');
    const visibleCurrentNodeId =
      current?.kind === 'progress' &&
      current.currentNodeId &&
      nodes.some((node) => node.nodeId === current.currentNodeId)
        ? current.currentNodeId
        : null;
    setSelectedId(
      (id) => id ?? visibleCurrentNodeId ?? nodes[0]?.nodeId ?? null,
    );
  }, [events, job, nodes]);

  useEffect(() => {
    if (!job || !selectedId) return;
    void loadOptions(selectedId, null).catch((caught: unknown) => {
      if (!terminal) return;
      setError(caught instanceof Error ? caught.message : String(caught));
    });
  }, [job?.jobId, selectedId, terminal, loadOptions]);

  useEffect(() => {
    if (!active || !optionCue || optionCue.nodeId !== selectedId) return;
    void loadOptions(selectedId, null).catch(() => setConnected(false));
  }, [active, loadOptions, optionCue, selectedId]);

  useEffect(() => {
    if (!job || !['running', 'validating'].includes(job.state)) return;
    const timer = window.setInterval(() => {
      void refreshRun(job.jobId).catch(() => setConnected(false));
    }, 1800);
    return () => window.clearInterval(timer);
  }, [job?.jobId, job?.state, refreshRun]);

  const selected =
    nodes.find((node) => node.nodeId === selectedId) ?? nodes[0] ?? null;
  const nodeById = useMemo(
    () => new Map(nodes.map((node) => [node.nodeId, node])),
    [nodes],
  );
  const pathNodeIds = useMemo(() => {
    const ids = new Set<string>();
    if (!path) return ids;
    let current = nodes.find(
      (node) => node.article.pageId === path.target.pageId,
    );
    while (current && !ids.has(current.nodeId)) {
      ids.add(current.nodeId);
      current = current.parentId ? nodeById.get(current.parentId) : undefined;
    }
    return ids;
  }, [nodeById, nodes, path]);
  const graph = useMemo(() => {
    const { positions, rendered } = layoutTree(nodes, NODE_WINDOW);
    const flowNodes: Node<{ label: ReactNode }>[] = rendered.map((node) => ({
      id: node.nodeId,
      position: positions.get(node.nodeId) ?? { x: 0, y: 0 },
      data: {
        label: (
          <button
            className={[
              'article-node',
              node.status,
              node.nodeId === selectedId ? 'selected' : '',
              pathNodeIds.has(node.nodeId) ? 'exact-path-node' : '',
              entryCue?.nodeId === node.nodeId ? 'entry-event' : '',
              returnCue?.fromNodeId === node.nodeId ? 'backtracked-event' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onClick={() => {
              setSelectedId(node.nodeId);
              setFollowCurrent(false);
            }}
            aria-label={`${node.article.title}, ${node.status}`}
            title={node.article.title}
            data-event-sequence={
              entryCue?.nodeId === node.nodeId ? entryCue.sequence : undefined
            }
            data-return-sequence={
              returnCue?.fromNodeId === node.nodeId
                ? returnCue.sequence
                : undefined
            }
          >
            <strong>{node.article.title}</strong>
            <span>
              {node.status === 'target'
                ? 'Destination reached'
                : node.parentId === null
                  ? 'Source'
                  : node.status}
            </span>
            {pathNodeIds.has(node.nodeId) && (
              <span className="path-node-label">On exact path</span>
            )}
            <small>
              {node.extractionState === 'uninspected'
                ? 'Links not inspected'
                : `${node.outgoingOptionCount ?? 'Unknown'} observed · ${node.childCount} visited children`}
            </small>
          </button>
        ),
      },
      sourcePosition: Position.Bottom,
      targetPosition: Position.Top,
      draggable: false,
    }));
    const flowEdges: Edge[] = rendered
      .filter((node) => node.parentId && positions.has(node.parentId))
      .map((node) => ({
        id: `${node.parentId}-${node.nodeId}${returnCue?.fromNodeId === node.nodeId && returnCue.toNodeId === node.parentId ? `-return-${returnCue.sequence}` : ''}`,
        source: node.parentId!,
        target: node.nodeId,
        type: 'smoothstep',
        animated: false,
        className: [
          pathNodeIds.has(node.parentId!) && pathNodeIds.has(node.nodeId)
            ? 'exact-path-edge'
            : '',
          entryCue?.nodeId === node.nodeId ? 'forward-entry-edge' : '',
          returnCue?.fromNodeId === node.nodeId &&
          returnCue.toNodeId === node.parentId
            ? 'backtrack-return-edge'
            : '',
        ]
          .filter(Boolean)
          .join(' '),
        ...(returnCue?.fromNodeId === node.nodeId &&
        returnCue.toNodeId === node.parentId
          ? {
              markerStart: {
                type: MarkerType.ArrowClosed,
                color: 'var(--returned-text)',
              },
              label: 'DFS return',
              labelStyle: { fill: 'var(--returned-text)', fontWeight: 700 },
              labelBgStyle: { fill: 'var(--returned-bg)' },
            }
          : {}),
      }));
    return { flowNodes, flowEdges, total: nodes.length };
  }, [entryCue, nodes, pathNodeIds, returnCue, selectedId]);

  function clearTraversalCues() {
    if (returnCueTimer.current !== null) {
      window.clearTimeout(returnCueTimer.current);
      returnCueTimer.current = null;
    }
    setEntryCue(null);
    setOptionCue(null);
    setReturnCue(null);
  }

  async function startSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!validArticleUrl(sourceUrl) || !validArticleUrl(targetUrl)) {
      setError(
        'Enter both HTTPS English Wikipedia article URLs (https://en.wikipedia.org/wiki/…).',
      );
      return;
    }
    if (!Number.isInteger(budget) || budget < 1 || budget > 100_000) {
      setError('Article budget must be an integer between 1 and 100,000.');
      return;
    }
    if (!liveEnabled && !kiwixEnabled) {
      setError(
        kiwixUnavailableReason ??
          'No article source is available. Check the local Kiwix dataset and Live Wikipedia configuration.',
      );
      return;
    }
    clearTraversalCues();
    setHasManuallyMoved(false);
    setBusy(true);
    try {
      await request(`${API}/session`);
      const result = await request<RunResponse>(`${API}/runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceUrl,
          targetUrl,
          maxArticles: budget,
          traversalMode,
        }),
      });
      setJob(result.job);
      setNodes([]);
      setEvents([]);
      historyJobId.current = null;
      setPath(null);
      setPathUnavailable(null);
      setOptions([]);
      setSelectedId(null);
      lastSequence.current = 0;
      setActivity('Connecting to search…');
      await refreshRun(result.job.jobId);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function cancelSearch() {
    if (!job) return;
    setActivity('Cancelling search…');
    try {
      await request(`${API}/runs/${job.jobId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      await refreshRun(job.jobId);
      clearTraversalCues();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  async function searchAgain() {
    clearTraversalCues();
    setHasManuallyMoved(false);
    setJob(null);
    setNodes([]);
    setEvents([]);
    historyJobId.current = null;
    setPath(null);
    setPathUnavailable(null);
    setOptions([]);
    setSelectedId(null);
    setError('');
    setActivity('Ready');
  }

  async function loadMoreHistory() {
    if (!job || !historyCursor) return;
    const page = await request<Page<TraversalEvent>>(
      pageUrl(`${API}/runs/${job.jobId}/history`, historyCursor, 200),
    );
    setEvents((current) => {
      const bySequence = new Map(
        current.map((event) => [event.sequence, event]),
      );
      page.items.forEach((event) => bySequence.set(event.sequence, event));
      return [...bySequence.values()].sort(
        (left, right) => left.sequence - right.sequence,
      );
    });
    setHistoryCursor(page.nextCursor);
  }

  async function loadMoreNodes() {
    if (!job || !treeCursor) return;
    const page = await request<Page<Article>>(
      pageUrl(`${API}/runs/${job.jobId}/tree`, treeCursor, NODE_WINDOW),
    );
    setNodes((current) => [
      ...current,
      ...page.items.map((item) => ArticleNodeSchema.parse(item)),
    ]);
    setTreeCursor(page.nextCursor);
    setTreeTotal(page.totalCount);
  }

  async function loadMorePath() {
    if (!job || !pathCursor) return;
    const page = await request<Page<NavigationPath['steps'][number]>>(
      pageUrl(`${API}/runs/${job.jobId}/path`, pathCursor),
    );
    setPathPage((current) => [...current, ...page.items]);
    setPathCursor(page.nextCursor);
  }

  const currentTitle =
    nodes.find((node) => node.status === 'active')?.article.title ??
    nodes.at(-1)?.article.title ??
    '—';
  const currentNodeId =
    nodes.find((node) => node.status === 'active')?.nodeId ??
    entryCue?.nodeId ??
    null;
  const sourceNodeId =
    nodes.find((node) => node.parentId === null)?.nodeId ?? null;
  const targetNodeId = path
    ? (nodes.find((node) => node.article.pageId === path.target.pageId)
        ?.nodeId ?? null)
    : null;

  return (
    <main className="shell">
      <header className="topbar flex items-center">
        <a className="brand" href="/">
          WikiPath
        </a>
        <span>Depth-first path explorer</span>
      </header>
      {!job ? (
        <section className="panel form-panel">
          <p className="eyebrow">WIKIPEDIA · DEPTH-FIRST SEARCH</p>
          <h1>Find a path through Wikipedia</h1>
          <p className="intro">
            Choose strict link-order DFS or guided DFS. Both use a real
            depth-first stack and backtracking.
          </p>
          <form onSubmit={(event) => void startSearch(event)} noValidate>
            <label>
              Source article URL <em>Required</em>
              <input
                aria-label="Source article URL"
                type="url"
                autoComplete="url"
                value={sourceUrl}
                onChange={(event) => setSourceUrl(event.target.value)}
                placeholder="https://en.wikipedia.org/wiki/Film"
                required
              />
            </label>
            <label>
              Destination article URL <em>Required</em>
              <input
                aria-label="Destination article URL"
                type="url"
                autoComplete="url"
                value={targetUrl}
                onChange={(event) => setTargetUrl(event.target.value)}
                placeholder="https://en.wikipedia.org/wiki/Marvel_Comics"
                required
              />
            </label>
            <label className="budget-label">
              Maximum unique articles{' '}
              <input
                aria-label="Maximum unique articles"
                type="number"
                min={1}
                max={100_000}
                step={1}
                value={budget}
                onChange={(event) => setBudget(Number(event.target.value))}
              />
            </label>
            <label className="mode-label">
              Traversal mode
              <select
                aria-label="Traversal mode"
                value={traversalMode}
                onChange={(event) =>
                  setTraversalMode(event.target.value as TraversalMode)
                }
              >
                <option value="strict">Strict DFS</option>
                <option value="guided">Guided DFS</option>
              </select>
            </label>
            <p className="helper mode-help">
              {traversalMode === 'guided'
                ? 'Guided DFS prioritizes observed links using destination title, link label and local context. It remains depth-first, checks canonical identities, and does not guarantee the shortest path.'
                : 'Strict DFS follows the original hyperlink order and returns the first route it discovers; it does not guarantee the shortest path.'}
            </p>
            <p className="helper" role="status">
              {!liveConfigurationLoaded
                ? 'Checking local Kiwix and Live Wikipedia availability…'
                : `${kiwixEnabled ? `Local Kiwix dataset enabled${kiwixSnapshotVersion ? ` · snapshot ${kiwixSnapshotVersion.slice(7, 19)}` : ''}. ` : ''}${liveEnabled && liveOperationalLimits ? `Live Wikipedia fallback is enabled with at most ${liveOperationalLimits.maxRequests} API requests per run, one active run and one request at a time; at least ${liveOperationalLimits.minRequestIntervalMs.toLocaleString()} ms between requests, ${liveOperationalLimits.requestTimeoutMs / 1_000}s per request and ${liveOperationalLimits.maxRunDurationMs / 60_000} min per run.` : kiwixEnabled ? 'Live fallback is disabled; articles outside this local dataset cannot be retrieved.' : (kiwixUnavailableReason ?? 'Local Kiwix and Live Wikipedia are unavailable. Configure one article source to start a search.')}`}
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button
              className="primary"
              type="submit"
              disabled={
                busy ||
                (!liveEnabled && !kiwixEnabled) ||
                !validArticleUrl(sourceUrl) ||
                !validArticleUrl(targetUrl) ||
                !Number.isInteger(budget) ||
                budget < 1 ||
                budget > 100_000
              }
            >
              {busy ? 'Starting…' : 'Start search'}
            </button>
          </form>
        </section>
      ) : (
        <>
          <section className="run-header">
            <div>
              <p className="eyebrow">
                {job.providerKind.toUpperCase()} PROVIDER ·{' '}
                {job.traversalMode === 'guided' ? 'GUIDED DFS' : 'STRICT DFS'}
              </p>
              <h1>
                {job.source?.title ?? sourceUrl.split('/').at(-1)}{' '}
                <span>→</span>{' '}
                {job.target?.title ?? targetUrl.split('/').at(-1)}
              </h1>
              <p className="run-state">
                <i className={connected ? 'dot online' : 'dot'} />
                {active ? activity : displayState(job)}
                {active && !connected ? ' · reconnecting' : ''}
              </p>
              <p
                className="sr-only"
                role="status"
                aria-live="polite"
                aria-atomic="true"
              >
                {!connected
                  ? 'Connection interrupted. Reconnecting or synchronizing recorded events.'
                  : terminal
                    ? displayState(job)
                    : activity.startsWith('Waiting')
                      ? activity
                      : active
                        ? 'Search in progress.'
                        : ''}
              </p>
            </div>
            {active ? (
              <button
                className="secondary danger-button"
                onClick={() => void cancelSearch()}
              >
                Cancel search
              </button>
            ) : (
              <button className="secondary" onClick={() => void searchAgain()}>
                Search again
              </button>
            )}
          </section>
          {error && (
            <p className="error global-error" role="alert">
              {error}
            </p>
          )}
          <section className="metrics" aria-label="Search statistics">
            <Metric
              label="Articles visited"
              value={`${job.metrics.uniqueVisits} / ${job.requestedArticleBudget}`}
            />
            <Metric label="Current article" value={currentTitle} />
            <Metric
              label={terminal ? 'Maximum depth' : 'Depth'}
              value={job.metrics.currentDepth ?? job.metrics.maximumDepth}
            />
            <Metric label="Backtracks" value={job.metrics.normalBacktracks} />
            <Metric
              label="Elapsed"
              value={`${(job.metrics.elapsedMs / 1000).toFixed(1)}s`}
            />
          </section>
          {terminal && (
            <div className={`outcome ${job.state}`}>
              <strong>{displayState(job)}</strong>
              <span>
                {job.state === 'found'
                  ? job.traversalMode === 'guided'
                    ? `${pathTotal} observed link clicks · relevance-prioritized DFS; not guaranteed shortest`
                    : `${pathTotal} observed link clicks · first route found by strict DFS`
                  : (job.terminalReason ??
                    pathUnavailable?.reason ??
                    'Partial exploration records are available below.')}
              </span>
              {job.traversalMode === 'guided' && terminal && (
                <span>
                  Relevance scoring overhead:{' '}
                  {job.profile.relevanceScoringMs.toFixed(2)} ms
                </span>
              )}
            </div>
          )}
          {terminal && ['live', 'hybrid'].includes(job.providerKind) && (
            <details className="panel profile-panel">
              <summary>Article source timing profile</summary>
              <dl>
                <div>
                  <dt>Identity resolution</dt>
                  <dd>{job.profile.resolutionMs.toFixed(0)} ms</dd>
                </div>
                <div>
                  <dt>Article parsing</dt>
                  <dd>{job.profile.parsingMs.toFixed(0)} ms</dd>
                </div>
                <div>
                  <dt>Scheduler waiting</dt>
                  <dd>{job.profile.schedulerWaitMs.toFixed(0)} ms</dd>
                </div>
                <div>
                  <dt>Network time</dt>
                  <dd>{job.profile.networkMs.toFixed(0)} ms</dd>
                </div>
                <div>
                  <dt>Identity cache hits</dt>
                  <dd>{job.profile.identityCacheHits}</dd>
                </div>
                <div>
                  <dt>Extracted link cache hits</dt>
                  <dd>{job.profile.extractedLinksCacheHits}</dd>
                </div>
                {job.providerKind === 'hybrid' && (
                  <>
                    <div>
                      <dt>Kiwix local requests</dt>
                      <dd>{job.profile.kiwixRequests}</dd>
                    </div>
                    <div>
                      <dt>Kiwix cache hits</dt>
                      <dd>{job.profile.kiwixCacheHits}</dd>
                    </div>
                    <div>
                      <dt>Kiwix retrieval and parsing</dt>
                      <dd>{job.profile.kiwixMs.toFixed(0)} ms</dd>
                    </div>
                  </>
                )}
              </dl>
              <p className="helper">
                Resolution time includes its API wait and network time; cache
                counts are also included in total cache hits.
              </p>
            </details>
          )}
          <section className="results-grid">
            <section className="panel tree-panel">
              <div className="result-jumps">
                <a href="#exploration-tree">Jump to exploration tree</a>
                <a href="#exact-path">Jump to exact path</a>
              </div>
              <div className="section-heading">
                <div>
                  <p className="eyebrow">RECORDED FIRST VISITS</p>
                  <h2>DFS exploration tree</h2>
                </div>
                <span className="count">
                  {graph.total} of {treeTotal} articles loaded
                </span>
              </div>
              {treeTotal > NODE_WINDOW && (
                <p className="helper">
                  Canvas is capped at {NODE_WINDOW} nodes per view. The ordered
                  list below exposes each loaded page; load more recorded nodes
                  as needed.
                </p>
              )}
              <div
                id="exploration-tree"
                className="flow-wrap"
                role="region"
                aria-label="Interactive DFS exploration tree"
              >
                <div className="tree-toolbar">
                  <label className="follow-toggle">
                    <input
                      type="checkbox"
                      checked={followCurrent}
                      onChange={(event) =>
                        setFollowCurrent(event.target.checked)
                      }
                    />
                    Follow current article
                  </label>
                  <span className="helper">
                    Manual pan or article selection turns following off.
                  </span>
                </div>
                <ReactFlow
                  nodes={graph.flowNodes}
                  edges={graph.flowEdges}
                  fitView
                  fitViewOptions={{ padding: 0.2 }}
                  nodesConnectable={false}
                  nodesDraggable={false}
                  elementsSelectable
                  zoomOnDoubleClick={false}
                  onMoveStart={(event) => {
                    if (event) {
                      setFollowCurrent(false);
                      setHasManuallyMoved(true);
                    }
                  }}
                >
                  <GraphViewportActions
                    sourceNodeId={sourceNodeId}
                    currentNodeId={currentNodeId}
                    targetNodeId={targetNodeId}
                    nodeCount={graph.flowNodes.length}
                    isTerminal={Boolean(terminal)}
                    hasManuallyMoved={hasManuallyMoved}
                    followCurrent={followCurrent}
                    onFocus={(nodeId) => {
                      setSelectedId(nodeId);
                      setFollowCurrent(false);
                    }}
                  />
                  <Background gap={24} size={1} />
                  <MiniMap
                    pannable
                    zoomable
                    nodeColor={(node) =>
                      node.id === targetNodeId ? '#047857' : '#64748b'
                    }
                    nodeStrokeColor="#334155"
                    maskColor="rgba(148, 163, 184, 0.16)"
                    style={{
                      width: 120,
                      height: 82,
                      borderRadius: 8,
                    }}
                  />
                  <Controls />
                </ReactFlow>
              </div>
              <details className="tree-list">
                <summary>Accessible article list ({nodes.length})</summary>
                <ol aria-label="Recorded DFS tree in first-visit order">
                  {nodes.map((node) => (
                    <li
                      key={node.nodeId}
                      style={{ marginInlineStart: `${node.depth * 16}px` }}
                    >
                      <button
                        aria-pressed={node.nodeId === selectedId}
                        aria-label={`${node.article.title}, level ${node.depth + 1}, ${node.status}`}
                        onClick={() => {
                          setSelectedId(node.nodeId);
                          setFollowCurrent(false);
                        }}
                      >
                        {node.article.title} — {node.status};{' '}
                        {node.outgoingOptionCount === null
                          ? 'options unknown'
                          : `${node.outgoingOptionCount} observed options`}
                        , {node.childCount} visited children
                      </button>
                    </li>
                  ))}
                </ol>
                {treeCursor && (
                  <button
                    className="secondary small"
                    disabled={active}
                    onClick={() =>
                      void loadMoreNodes().catch((caught: unknown) =>
                        setError(
                          caught instanceof Error
                            ? caught.message
                            : String(caught),
                        ),
                      )
                    }
                  >
                    Load next 100 recorded articles
                  </button>
                )}
              </details>
              <div className="history">
                <div className="section-heading">
                  <h3>Traversal and backtracking history</h3>
                  <span className="count">{events.length} loaded</span>
                </div>
                <ol>
                  {events.slice(-40).map((event) => (
                    <li key={event.sequence}>
                      <span className="seq">#{event.sequence}</span>
                      {event.kind === 'branch_returned'
                        ? `DFS return: ${nodeById.get(event.fromNodeId)?.article.title ?? event.fromNodeId} → ${event.toNodeId ? (nodeById.get(event.toNodeId)?.article.title ?? event.toNodeId) : 'root complete'}`
                        : event.kind === 'node_entered'
                          ? `Visited ${nodeById.get(event.nodeId)?.article.title ?? event.nodeId} at depth ${event.depth}`
                          : event.kind === 'provider_wait'
                            ? `Waiting: ${event.operation}`
                            : event.kind === 'retrieval_failed'
                              ? `Retrieval failed: ${event.message}`
                              : event.kind === 'run_finished'
                                ? displayState({ ...job, state: event.status })
                                : event.kind.replaceAll('_', ' ')}
                    </li>
                  ))}
                </ol>
                {historyCursor && (
                  <button
                    className="secondary small"
                    disabled={active}
                    onClick={() =>
                      void loadMoreHistory().catch((caught: unknown) =>
                        setError(
                          caught instanceof Error
                            ? caught.message
                            : String(caught),
                        ),
                      )
                    }
                  >
                    Load more history
                  </button>
                )}
              </div>
            </section>
            <aside className="panel inspector">
              <p className="eyebrow">INSPECT A RECORDED ARTICLE</p>
              <h2>{selected?.article.title ?? 'Select an article'}</h2>
              {selected && (
                <>
                  <p className="helper">
                    {selected.status} · depth {selected.depth}
                    <br />
                    Article identity: {sourceLabel(selected.article.dataSource)}
                    <br />
                    Link observation:{' '}
                    {sourceLabel(
                      selected.observationSource ?? selected.article.dataSource,
                    )}
                    {selected.snapshotVersion
                      ? ` · snapshot ${selected.snapshotVersion.slice(7, 19)}`
                      : ''}
                    <br />
                    {selected.extractionState === 'uninspected'
                      ? 'Links not inspected'
                      : selected.extractionState === 'partial'
                        ? `Partial extraction · ${selected.outgoingOptionCount ?? 'unknown'} options`
                        : `${selected.outgoingOptionCount ?? 'unknown'} observed options · ${selected.childCount} visited children`}
                  </p>
                  <a
                    className="text-link"
                    href={selected.article.canonicalUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open article on Wikipedia ↗
                  </a>
                  <h3>
                    Observed options <small>({optionsTotal})</small>
                  </h3>
                  {options.length === 0 ? (
                    <p className="helper">
                      No recorded options for this article.
                    </p>
                  ) : (
                    <ol className="option-list">
                      {options
                        .slice(optionPage * 5, optionPage * 5 + 5)
                        .map((option) => (
                          <li
                            className={
                              optionCue?.optionId === option.optionId
                                ? `option-event ${optionCue.status}`
                                : ''
                            }
                            data-event-sequence={
                              optionCue?.optionId === option.optionId
                                ? optionCue.sequence
                                : undefined
                            }
                            key={option.optionId}
                          >
                            <span className={`status-pill ${option.status}`}>
                              {option.status.replaceAll('_', ' ')}
                            </span>
                            <a
                              href={option.safeClickUrl}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {option.observedLabel || option.targetReference}
                            </a>
                            <small>
                              {option.targetPageId
                                ? (nodeById.get(option.targetPageId)?.article
                                    .title ?? option.targetReference)
                                : 'Target not resolved'}
                            </small>
                            {option.context && <small>{option.context}</small>}
                            {job.traversalMode === 'guided' &&
                              option.relevance && (
                                <small className="relevance-details">
                                  Guided priority #
                                  {option.relevance.guidedOrder}
                                  {' · '}score {option.relevance.score}/1000
                                  {' · '}
                                  {relevanceDescription(option)}
                                </small>
                              )}
                          </li>
                        ))}
                    </ol>
                  )}
                  {optionsTotal > 5 && (
                    <div className="pager">
                      <button
                        className="secondary small"
                        disabled={optionPage === 0}
                        onClick={() =>
                          setOptionPage((page) => Math.max(0, page - 1))
                        }
                      >
                        Previous
                      </button>
                      <span>
                        {optionPage * 5 + 1}–
                        {Math.min(optionPage * 5 + 5, optionsTotal)} of{' '}
                        {optionsTotal}
                      </span>
                      <button
                        className="secondary small"
                        disabled={
                          (active && optionPage * 5 + 5 >= options.length) ||
                          (optionPage * 5 + 5 >= options.length &&
                            !optionCursor)
                        }
                        onClick={() => {
                          if (
                            optionPage * 5 + 5 >= options.length &&
                            optionCursor
                          )
                            void loadOptions(
                              selected.nodeId,
                              optionCursor,
                              false,
                            );
                          else setOptionPage((page) => page + 1);
                        }}
                      >
                        Next
                      </button>
                    </div>
                  )}
                </>
              )}
            </aside>
          </section>
          <section className="panel path-panel">
            <span id="exact-path" className="jump-target" />
            <p className="eyebrow">SEPARATE VERIFIED RESULT</p>
            <h2>Exact navigation path</h2>
            {active && (
              <p className="helper">
                The destination path is shown after DFS reaches it.
              </p>
            )}
            {terminal && job.state !== 'found' && (
              <p className="outcome-copy">
                No destination path was found in this run. This result describes
                this run’s limit or interruption; it does not establish global
                unreachability.
              </p>
            )}
            {path && (
              <>
                <p className="helper">
                  {pathTotal} clicks ·{' '}
                  {job.traversalMode === 'guided'
                    ? 'Guided DFS prioritizes relevance and does not guarantee the shortest path.'
                    : 'Strict DFS follows original link order and does not guarantee the shortest path.'}{' '}
                  Each article and link lists its recorded source.
                </p>
                <ol className="path-steps">
                  <li className="path-article">
                    <span className="path-number">0</span>
                    <div>
                      <strong>{path.source.title}</strong>
                      <a
                        href={path.source.canonicalUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open article ↗
                      </a>
                      {pathTotal === 0 && (
                        <span className="status-pill child_visit">
                          Source and destination
                        </span>
                      )}
                      <small>
                        Article source: {sourceLabel(path.source.dataSource)}
                        {path.source.snapshotVersion
                          ? ` · snapshot ${path.source.snapshotVersion.slice(7, 19)}`
                          : ''}
                      </small>
                    </div>
                  </li>
                  {pathPage.map((step) => (
                    <li className="path-step" key={step.optionId}>
                      <div className="click-instruction">
                        On <strong>{step.from.title}</strong>, click{' '}
                        <a
                          href={step.safeClickUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          “
                          {step.observedLabel ||
                            'recorded hyperlink (label unavailable)'}
                          ” ↗
                        </a>
                      </div>
                      <small className="helper">
                        Link evidence: {sourceLabel(step.observationSource)}
                        {step.snapshotVersion
                          ? ` · snapshot ${step.snapshotVersion.slice(7, 19)}`
                          : ''}
                      </small>
                      <div className="path-article">
                        <span className="path-number">{step.position}</span>
                        <div>
                          <strong>{step.next.title}</strong>
                          <a
                            href={step.next.canonicalUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open article ↗
                          </a>
                          <small>
                            Article source: {sourceLabel(step.next.dataSource)}
                            {step.next.snapshotVersion
                              ? ` · snapshot ${step.next.snapshotVersion.slice(7, 19)}`
                              : ''}
                          </small>
                          {step.context && <small>{step.context}</small>}
                          {step.redirectChain.length > 0 && (
                            <small>
                              Redirect: {step.redirectChain.join(' → ')}
                            </small>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ol>
                {pathCursor && (
                  <button
                    className="secondary"
                    onClick={() => void loadMorePath()}
                  >
                    Load next {PAGE_SIZE} path steps
                  </button>
                )}
              </>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong title={String(value)}>{value}</strong>
    </div>
  );
}

function GraphViewportActions({
  sourceNodeId,
  currentNodeId,
  targetNodeId,
  nodeCount,
  isTerminal,
  hasManuallyMoved,
  followCurrent,
  onFocus,
}: {
  sourceNodeId: string | null;
  currentNodeId: string | null;
  targetNodeId: string | null;
  nodeCount: number;
  isTerminal: boolean;
  hasManuallyMoved: boolean;
  followCurrent: boolean;
  onFocus: (nodeId: string) => void;
}) {
  const { fitView, getNode, setCenter } = useReactFlow();
  const fitState = useRef<'pending' | 'initial' | 'terminal'>('pending');
  const centerNode = useCallback(
    (nodeId: string | null) => {
      if (!nodeId) return;
      const node = getNode(nodeId);
      if (!node) return;
      const width = node.measured?.width ?? node.width ?? 208;
      const height = node.measured?.height ?? node.height ?? 96;
      const reducedMotion = window.matchMedia(
        '(prefers-reduced-motion: reduce)',
      ).matches;
      void setCenter(
        node.position.x + width / 2,
        node.position.y + height / 2,
        {
          duration: reducedMotion ? 0 : 180,
          zoom: 0.8,
        },
      );
    },
    [getNode, setCenter],
  );

  useEffect(() => {
    if (
      nodeCount === 0 ||
      hasManuallyMoved ||
      fitState.current === 'terminal' ||
      (fitState.current === 'initial' && !isTerminal)
    ) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      void fitView({ padding: 0.2, duration: 0 });
      fitState.current = isTerminal ? 'terminal' : 'initial';
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fitView, hasManuallyMoved, isTerminal, nodeCount]);

  useEffect(() => {
    const container = document.querySelector('.flow-wrap');
    if (!container) return;
    let pendingFrame: number | null = null;
    const fitAfterResize = () => {
      if (
        fitState.current !== 'terminal' ||
        hasManuallyMoved ||
        pendingFrame !== null
      ) {
        return;
      }
      pendingFrame = window.requestAnimationFrame(() => {
        pendingFrame = null;
        void fitView({ padding: 0.2, duration: 0 });
      });
    };
    const observer = new ResizeObserver(fitAfterResize);
    observer.observe(container);
    window.addEventListener('resize', fitAfterResize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', fitAfterResize);
      if (pendingFrame !== null) window.cancelAnimationFrame(pendingFrame);
    };
  }, [fitView, hasManuallyMoved]);

  useEffect(() => {
    if (
      followCurrent &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      centerNode(currentNodeId);
    }
  }, [centerNode, currentNodeId, followCurrent]);

  const focus = (nodeId: string | null) => {
    if (!nodeId) return;
    onFocus(nodeId);
    centerNode(nodeId);
  };

  return (
    <div
      className="viewport-actions"
      role="group"
      aria-label="Tree focus controls"
    >
      <button
        type="button"
        onClick={() =>
          void fitView({
            padding: 0.2,
            duration: window.matchMedia('(prefers-reduced-motion: reduce)')
              .matches
              ? 0
              : 180,
          })
        }
      >
        Fit visible
      </button>
      <button
        type="button"
        disabled={!sourceNodeId}
        onClick={() => focus(sourceNodeId)}
      >
        Source
      </button>
      <button
        type="button"
        disabled={!currentNodeId}
        onClick={() => focus(currentNodeId)}
      >
        Current
      </button>
      <button
        type="button"
        disabled={!targetNodeId}
        onClick={() => focus(targetNodeId)}
      >
        Found path
      </button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
