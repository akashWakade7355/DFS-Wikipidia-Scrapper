import {
  StrictMode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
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
} from '@wikipath/shared';
import {
  getTraversalVisualCue,
  type TraversalVisualCue,
} from './traversal-visual-state';
import { layoutTree } from './tree-layout';
import { getTreePathHighlight, navigationEdgeKey } from './tree-path-highlight';
import './style.css';

const API = '/api';
const PAGE_SIZE = 50;
const NODE_WINDOW = 100;
const THEME_STORAGE_KEY = 'wikipath-theme';
type Theme = 'dark' | 'light';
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
type ViewportSnapshot = { x: number; y: number; zoom: number };
type ViewportActions = {
  getViewport: () => ViewportSnapshot;
  setViewport: (
    viewport: ViewportSnapshot,
    options?: { duration?: number },
  ) => Promise<boolean>;
};

const MINIMAP_COLORS: Record<
  Theme,
  {
    source: string;
    current: string;
    visited: string;
    backtracked: string;
    failed: string;
    destination: string;
    neutral: string;
    stroke: string;
    mask: string;
  }
> = {
  dark: {
    source: '#93c5fd',
    current: '#fbbf24',
    visited: '#c7d2fe',
    backtracked: '#fed7aa',
    failed: '#fca5a5',
    destination: '#6ee7b7',
    neutral: '#94a3b8',
    stroke: '#0f172a',
    mask: 'rgba(15, 23, 42, 0.55)',
  },
  light: {
    source: '#1d4ed8',
    current: '#d97706',
    visited: '#3730a3',
    backtracked: '#92400e',
    failed: '#b91c1c',
    destination: '#047857',
    neutral: '#64748b',
    stroke: '#ffffff',
    mask: 'rgba(148, 163, 184, 0.16)',
  },
};

function initialTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'light'
      ? 'light'
      : 'dark';
  } catch {
    return 'dark';
  }
}

function displayNodeState(node: Article): string {
  if (node.parentId === null) {
    if (node.status === 'target') return 'Source and destination';
    if (node.status === 'active') return 'Source · current';
    if (node.status === 'exhausted') return 'Source · backtracked';
    if (node.status === 'failed') return 'Source · failed';
    if (node.status === 'visited') return 'Source · visited';
    return 'Source';
  }
  if (node.status === 'target') return 'Destination';
  if (node.status === 'active') return 'Current';
  if (node.status === 'exhausted') return 'Backtracked';
  if (node.status === 'failed') return 'Failed';
  return 'Visited';
}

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
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [sourceUrl, setSourceUrl] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [budget, setBudget] = useState(1000);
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
  const [treeTotal, setTreeTotal] = useState(0);
  const [events, setEvents] = useState<TraversalEvent[]>([]);
  const [path, setPath] = useState<Omit<NavigationPath, 'steps'> | null>(null);
  const [treePathSteps, setTreePathSteps] = useState<NavigationPath['steps']>(
    [],
  );
  const [pathUnavailable, setPathUnavailable] =
    useState<PathUnavailable | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [options, setOptions] = useState<LinkOption[]>([]);
  const [optionCursor, setOptionCursor] = useState<string | null>(null);
  const [optionsTotal, setOptionsTotal] = useState(0);
  const [optionsNodeId, setOptionsNodeId] = useState<string | null>(null);
  const [optionRevision, setOptionRevision] = useState(0);
  const [optionLoading, setOptionLoading] = useState(false);
  const [optionError, setOptionError] = useState('');
  const [optionSearch, setOptionSearch] = useState('');
  const [optionFilter, setOptionFilter] = useState<
    'all' | 'visited' | 'not-visited'
  >('all');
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
  const optionLoadGeneration = useRef(0);
  const optionExtractionSequence = useRef(0);
  const optionCursorRef = useRef<string | null>(null);
  const inspectorCloseButton = useRef<HTMLButtonElement | null>(null);
  const inspectorDialog = useRef<HTMLElement | null>(null);
  const inspectorTrigger = useRef<HTMLButtonElement | null>(null);
  const viewportSnapshot = useRef<ViewportSnapshot | null>(null);
  const viewportActions = useRef<ViewportActions | null>(null);
  const active = job !== null && ['running', 'validating'].includes(job.state);
  optionCursorRef.current = optionCursor;

  useLayoutEffect(() => {
    document.documentElement.dataset['theme'] = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // The theme still applies for this session when storage is unavailable.
    }
  }, [theme]);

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
      const highlightSteps = [...result.steps.items];
      let highlightCursor = result.steps.nextCursor;
      while (highlightCursor && highlightSteps.length < NODE_WINDOW - 1) {
        const nextPage = await request<
          Omit<NavigationPath, 'steps'> & {
            steps: Page<NavigationPath['steps'][number]>;
          }
        >(
          pageUrl(
            `${API}/runs/${jobId}/path`,
            highlightCursor,
            Math.min(PAGE_SIZE, NODE_WINDOW - 1 - highlightSteps.length),
          ),
        );
        highlightSteps.push(...nextPage.steps.items);
        highlightCursor = nextPage.steps.nextCursor;
      }
      setTreePathSteps(highlightSteps.slice(0, NODE_WINDOW - 1));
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
      setTreePathSteps([]);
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
    async (
      nodeId: string,
      cursor: string | null,
      replace = true,
      resetPage = true,
    ) => {
      const jobId = job?.jobId;
      if (!jobId) return null;
      const generation = replace
        ? ++optionLoadGeneration.current
        : optionLoadGeneration.current;
      setOptionLoading(true);
      setOptionError('');
      try {
        const page = await request<Page<LinkOption>>(
          pageUrl(
            `${API}/runs/${jobId}/nodes/${encodeURIComponent(nodeId)}/options`,
            cursor,
          ),
        );
        if (generation !== optionLoadGeneration.current) return null;
        setOptions((previous) => {
          if (replace) return page.items;
          const byId = new Map(
            previous.map((option) => [option.optionId, option]),
          );
          page.items.forEach((option) => byId.set(option.optionId, option));
          return [...byId.values()].sort(
            (left, right) => left.orderIndex - right.orderIndex,
          );
        });
        setOptionCursor(page.nextCursor);
        setOptionsTotal(page.totalCount);
        setOptionsNodeId(nodeId);
        if (replace) setOptionRevision((revision) => revision + 1);
        if (resetPage && replace) setOptionPage(0);
        return page;
      } catch (caught) {
        if (generation === optionLoadGeneration.current) {
          setOptionError(
            caught instanceof Error ? caught.message : String(caught),
          );
        }
        throw caught;
      } finally {
        if (generation === optionLoadGeneration.current)
          setOptionLoading(false);
      }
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
    if (!inspectorOpen || !job || !selectedId) return;
    setOptions([]);
    setOptionCursor(null);
    setOptionsTotal(0);
    setOptionsNodeId(null);
    setOptionError('');
    void loadOptions(selectedId, null).catch(() => undefined);
  }, [inspectorOpen, job?.jobId, selectedId, loadOptions]);

  useEffect(() => {
    if (!inspectorOpen || !job || !selectedId) return;
    const query = optionSearch.trim();
    if (!query && optionFilter === 'all') return;
    if (optionsNodeId !== selectedId || !optionCursor) return;
    let cancelled = false;
    const generation = optionLoadGeneration.current;
    let cursor: string | null = optionCursorRef.current;
    setOptionLoading(true);
    void (async () => {
      try {
        while (cursor && !cancelled) {
          const page = await request<Page<LinkOption>>(
            pageUrl(
              `${API}/runs/${job.jobId}/nodes/${encodeURIComponent(selectedId)}/options`,
              cursor,
            ),
          );
          if (cancelled || generation !== optionLoadGeneration.current) return;
          setOptions((previous) => {
            const byId = new Map(
              previous.map((option) => [option.optionId, option]),
            );
            page.items.forEach((option) => byId.set(option.optionId, option));
            return [...byId.values()].sort(
              (left, right) => left.orderIndex - right.orderIndex,
            );
          });
          cursor = page.nextCursor;
          setOptionCursor(cursor);
          setOptionsTotal(page.totalCount);
        }
      } catch (caught) {
        if (!cancelled && generation === optionLoadGeneration.current) {
          setOptionError(
            caught instanceof Error ? caught.message : String(caught),
          );
        }
      } finally {
        if (!cancelled && generation === optionLoadGeneration.current) {
          setOptionLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
      if (generation === optionLoadGeneration.current) {
        setOptionLoading(false);
      }
    };
  }, [
    inspectorOpen,
    job?.jobId,
    optionFilter,
    optionSearch,
    optionsNodeId,
    optionRevision,
    selectedId,
  ]);

  useEffect(() => {
    if (
      !inspectorOpen ||
      !active ||
      !optionCue ||
      optionCue.nodeId !== selectedId
    ) {
      return;
    }
    void loadOptions(selectedId, null, true, false).catch(() => undefined);
  }, [active, inspectorOpen, loadOptions, optionCue, selectedId]);

  const selectedOptionsExtraction = useMemo(
    () =>
      [...events]
        .reverse()
        .find(
          (event) =>
            event.kind === 'options_extracted' && event.nodeId === selectedId,
        ),
    [events, selectedId],
  );
  useEffect(() => {
    if (
      !inspectorOpen ||
      !active ||
      !selectedId ||
      !selectedOptionsExtraction ||
      selectedOptionsExtraction.sequence <= optionExtractionSequence.current
    ) {
      return;
    }
    optionExtractionSequence.current = selectedOptionsExtraction.sequence;
    void loadOptions(selectedId, null, true, false).catch(() => undefined);
  }, [
    active,
    inspectorOpen,
    loadOptions,
    selectedId,
    selectedOptionsExtraction?.sequence,
  ]);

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
  const graph = useMemo(() => {
    const { positions, rendered } = layoutTree(nodes, NODE_WINDOW);
    const pathHighlight = getTreePathHighlight(
      path,
      treePathSteps,
      new Set(rendered.map((node) => node.nodeId)),
    );
    const flowNodes: Node<{ label: ReactNode }>[] = rendered.map((node) => ({
      id: node.nodeId,
      position: positions.get(node.nodeId) ?? { x: 0, y: 0 },
      ariaLabel: `${node.article.title}, level ${node.depth + 1}, ${node.status}`,
      focusable: true,
      data: {
        label: (
          <button
            type="button"
            className={[
              'article-node',
              node.status,
              node.parentId === null ? 'source-node' : '',
              node.status === 'active' ? 'current-node' : '',
              node.status === 'visited' ? 'visited-node' : '',
              node.status === 'exhausted' ? 'backtracked-node' : '',
              node.status === 'failed' ? 'failed-node' : '',
              node.status === 'target' ? 'destination-node' : '',
              node.status === 'target' && path ? 'destination-found' : '',
              node.nodeId === selectedId ? 'selected' : '',
              pathHighlight.nodeIds.has(node.nodeId) ? 'exact-path-node' : '',
              entryCue?.nodeId === node.nodeId ? 'entry-event' : '',
              returnCue?.fromNodeId === node.nodeId ? 'backtracked-event' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onClick={(event) => showInspector(node.nodeId, event.currentTarget)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              event.stopPropagation();
              showInspector(node.nodeId, event.currentTarget);
            }}
            aria-pressed={node.nodeId === selectedId}
            aria-label={`${node.article.title}, level ${node.depth + 1}, ${displayNodeState(node)}`}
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
            <span>{displayNodeState(node)}</span>
            {pathHighlight.nodeIds.has(node.nodeId) && (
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
        type: 'default',
        animated: false,
        className: [
          pathHighlight.edgeKeys.has(
            navigationEdgeKey(
              node.parentId!,
              node.incomingOptionId ?? '',
              node.nodeId,
            ),
          )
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
    return {
      flowNodes,
      flowEdges,
      total: nodes.length,
      hiddenPathArticleCount: pathHighlight.hiddenArticleCount,
    };
  }, [entryCue, nodes, path, returnCue, selectedId, treePathSteps]);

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
        }),
      });
      setJob(result.job);
      setNodes([]);
      setEvents([]);
      historyJobId.current = null;
      setPath(null);
      setPathUnavailable(null);
      setTreePathSteps([]);
      setOptions([]);
      setSelectedId(null);
      lastSequence.current = 0;
      optionExtractionSequence.current = 0;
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
    setTreePathSteps([]);
    setOptions([]);
    setSelectedId(null);
    setError('');
    setActivity('Ready');
  }

  async function loadMorePath() {
    if (!job || !pathCursor) return;
    const result = await request<
      Omit<NavigationPath, 'steps'> & {
        steps: Page<NavigationPath['steps'][number]>;
      }
    >(pageUrl(`${API}/runs/${job.jobId}/path`, pathCursor));
    setPathPage((current) => [...current, ...result.steps.items]);
    setPathCursor(result.steps.nextCursor);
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
  const filteredOptions = useMemo(() => {
    const query = optionSearch.trim().toLocaleLowerCase();
    return options.filter((option) => {
      const visited =
        option.status === 'child_visit' || option.status === 'already_visited';
      if (optionFilter === 'visited' && !visited) return false;
      if (optionFilter === 'not-visited' && visited) return false;
      if (!query) return true;
      const targetTitle = option.targetPageId
        ? nodeById.get(option.targetPageId)?.article.title
        : undefined;
      return [
        option.observedLabel,
        option.targetReference,
        targetTitle,
        option.context,
      ].some((value) => value?.toLocaleLowerCase().includes(query));
    });
  }, [nodeById, optionFilter, optionSearch, options]);

  const registerViewport = useCallback((actions: ViewportActions) => {
    viewportActions.current = actions;
  }, []);

  useLayoutEffect(() => {
    if (!inspectorOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    inspectorCloseButton.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previousOverflow;
      const trigger = inspectorTrigger.current;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (viewportSnapshot.current) {
            void viewportActions.current?.setViewport(
              viewportSnapshot.current,
              { duration: 0 },
            );
          }
          trigger?.focus({ preventScroll: true });
          inspectorTrigger.current = null;
        });
      });
    };
  }, [inspectorOpen]);

  function showInspector(nodeId: string, trigger: HTMLButtonElement) {
    inspectorTrigger.current = trigger;
    viewportSnapshot.current = viewportActions.current?.getViewport() ?? null;
    if (viewportSnapshot.current) {
      void viewportActions.current?.setViewport(viewportSnapshot.current, {
        duration: 0,
      });
    }
    setSelectedId(nodeId);
    setFollowCurrent(false);
    setHasManuallyMoved(true);
    optionExtractionSequence.current = lastSequence.current;
    setOptionSearch('');
    setOptionFilter('all');
    setOptionPage(0);
    setInspectorOpen(true);
  }

  function closeInspector() {
    setInspectorOpen(false);
  }

  function handleInspectorKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeInspector();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = inspectorDialog.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable?.length) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  return (
    <>
      <main className="shell" inert={inspectorOpen} aria-hidden={inspectorOpen}>
        <header className="topbar flex items-center">
          <a className="brand" href="/">
            WikiPath
          </a>
          <span className="topbar-tagline">Depth-first path explorer</span>
          <button
            className="secondary theme-toggle"
            type="button"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            onClick={() =>
              setTheme((current) => (current === 'dark' ? 'light' : 'dark'))
            }
          >
            <span className="theme-icon" aria-hidden="true">
              {theme === 'dark' ? '☼' : '☾'}
            </span>
            <span className="theme-toggle-label">
              {theme === 'dark' ? 'Light theme' : 'Dark theme'}
            </span>
          </button>
        </header>
        {!job ? (
          <section className="panel form-panel">
            <p className="eyebrow">WIKIPEDIA · DEPTH-FIRST SEARCH</p>
            <h1>Find a path through Wikipedia</h1>
            <p className="intro">
              Guided DFS ranks observed links by local relevance evidence while
              exploring one branch at a time with a depth-first stack and
              backtracking. It does not guarantee the shortest path.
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
                  {job.providerKind.toUpperCase()} PROVIDER · GUIDED DFS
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
                <button
                  className="secondary"
                  onClick={() => void searchAgain()}
                >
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
                    ? `${pathTotal} observed link clicks · relevance-prioritized DFS; not guaranteed shortest`
                    : (job.terminalReason ??
                      pathUnavailable?.reason ??
                      'Partial exploration records are available below.')}
                </span>
                {terminal && (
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
            <section className="results">
              <section className="panel tree-panel">
                <div className="result-jumps">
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
                    The canvas displays the first {NODE_WINDOW} recorded
                    articles in traversal order. The complete event record
                    remains available from the run history API.
                  </p>
                )}
                {path && graph.hiddenPathArticleCount > 0 && (
                  <p className="helper" role="status">
                    {graph.hiddenPathArticleCount} of {path.pathClickCount + 1}{' '}
                    articles on the recorded path are outside this {NODE_WINDOW}
                    -article canvas window. The exact path below retains the
                    complete route; only recorded path nodes and edges in the
                    visible window are highlighted.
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
                      onViewportReady={registerViewport}
                      onFocus={(nodeId) => {
                        setSelectedId(nodeId);
                        setFollowCurrent(false);
                      }}
                    />
                    <Background
                      gap={24}
                      size={1}
                      color={theme === 'dark' ? '#64748b' : '#cbd5e1'}
                    />
                    <MiniMap
                      pannable
                      zoomable
                      nodeColor={(flowNode) => {
                        const node = nodeById.get(flowNode.id);
                        const colors = MINIMAP_COLORS[theme];
                        if (!node) return colors.neutral;
                        if (node.status === 'target') return colors.destination;
                        if (node.parentId === null) return colors.source;
                        if (node.status === 'active') return colors.current;
                        if (node.status === 'exhausted')
                          return colors.backtracked;
                        if (node.status === 'failed') return colors.failed;
                        return colors.visited;
                      }}
                      nodeStrokeColor={MINIMAP_COLORS[theme].stroke}
                      maskColor={MINIMAP_COLORS[theme].mask}
                      style={{
                        width: 120,
                        height: 82,
                        borderRadius: 8,
                      }}
                    />
                    <Controls />
                  </ReactFlow>
                </div>
              </section>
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
                  No destination path was found in this run. This result
                  describes this run’s limit or interruption; it does not
                  establish global unreachability.
                </p>
              )}
              {path && (
                <>
                  <p className="helper">
                    {pathTotal} clicks · Guided DFS prioritizes relevance and
                    does not guarantee the shortest path. Each article and link
                    lists its recorded source.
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
                              Article source:{' '}
                              {sourceLabel(step.next.dataSource)}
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
      {inspectorOpen &&
        selected &&
        createPortal(
          <div className="inspector-backdrop">
            <section
              className="article-inspector"
              role="dialog"
              aria-modal="true"
              aria-labelledby="inspector-title"
              aria-describedby="inspector-summary"
              tabIndex={-1}
              ref={inspectorDialog}
              onKeyDown={handleInspectorKeyDown}
            >
              <header className="inspector-header">
                <div>
                  <p className="eyebrow">RECORDED ARTICLE INSPECTOR</p>
                  <h2 id="inspector-title">{selected.article.title}</h2>
                </div>
                <button
                  className="secondary inspector-close"
                  type="button"
                  aria-label="Close article inspector"
                  ref={inspectorCloseButton}
                  onClick={closeInspector}
                >
                  Close <span aria-hidden="true">×</span>
                </button>
              </header>
              <div className="inspector-content">
                <section
                  className="inspector-summary"
                  aria-labelledby="article-details-title"
                >
                  <div>
                    <p className="eyebrow">ARTICLE DETAILS</p>
                    <h3 id="article-details-title">
                      Recorded identity and traversal
                    </h3>
                    <dl className="inspector-details" id="inspector-summary">
                      <div>
                        <dt>Canonical title</dt>
                        <dd>{selected.article.title}</dd>
                      </div>
                      <div>
                        <dt>Canonical Wikipedia URL</dt>
                        <dd>
                          <a
                            href={selected.article.canonicalUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            {selected.article.canonicalUrl}
                          </a>
                        </dd>
                      </div>
                      <div>
                        <dt>Depth</dt>
                        <dd>{selected.depth}</dd>
                      </div>
                      <div>
                        <dt>Status</dt>
                        <dd>{displayNodeState(selected)}</dd>
                      </div>
                      <div>
                        <dt>Article source</dt>
                        <dd>{sourceLabel(selected.article.dataSource)}</dd>
                      </div>
                      <div>
                        <dt>Link observation source</dt>
                        <dd>
                          {sourceLabel(
                            selected.observationSource ??
                              selected.article.dataSource,
                          )}
                        </dd>
                      </div>
                      {selected.snapshotVersion && (
                        <div>
                          <dt>Snapshot</dt>
                          <dd>{selected.snapshotVersion}</dd>
                        </div>
                      )}
                      <div>
                        <dt>Observed hyperlinks</dt>
                        <dd>
                          {selected.outgoingOptionCount === null
                            ? 'Not recorded'
                            : selected.outgoingOptionCount}
                        </dd>
                      </div>
                      <div>
                        <dt>Visited children</dt>
                        <dd>{selected.childCount}</dd>
                      </div>
                      <div>
                        <dt>Extraction state</dt>
                        <dd>{selected.extractionState}</dd>
                      </div>
                    </dl>
                    <a
                      className="text-link inspector-open-link"
                      href={selected.article.canonicalUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open article on Wikipedia ↗
                    </a>
                  </div>
                  <div className="relationship-card">
                    <p className="eyebrow">RECORDED TREE RELATIONSHIPS</p>
                    <h3>Parent and visited children</h3>
                    {selected.parentId ? (
                      <p className="relationship-row">
                        <span>Parent</span>
                        {nodeById.has(selected.parentId) ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(selected.parentId);
                              setOptionSearch('');
                              setOptionFilter('all');
                              setOptionPage(0);
                            }}
                          >
                            {nodeById.get(selected.parentId)?.article.title} ·
                            depth {nodeById.get(selected.parentId)?.depth}
                          </button>
                        ) : (
                          <strong>
                            Parent is outside the loaded tree window
                          </strong>
                        )}
                      </p>
                    ) : (
                      <p className="helper">
                        This article is the traversal source and has no recorded
                        parent.
                      </p>
                    )}
                    <p className="relationship-row">
                      <span>Incoming recorded option</span>
                      <strong>{selected.incomingOptionId ?? 'None'}</strong>
                    </p>
                    <ul className="relationship-children">
                      {nodes
                        .filter((node) => node.parentId === selected.nodeId)
                        .map((child) => (
                          <li key={child.nodeId}>
                            <span>Visited child · depth {child.depth}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedId(child.nodeId);
                                setOptionSearch('');
                                setOptionFilter('all');
                                setOptionPage(0);
                              }}
                            >
                              {child.article.title}
                            </button>
                            <small>Recorded parent-child relationship</small>
                          </li>
                        ))}
                    </ul>
                    {selected.childCount >
                      nodes.filter((node) => node.parentId === selected.nodeId)
                        .length && (
                      <p className="helper">
                        {
                          nodes.filter(
                            (node) => node.parentId === selected.nodeId,
                          ).length
                        }{' '}
                        child article(s) are in the visible canvas window; the
                        run record reports {selected.childCount} visited
                        children.
                      </p>
                    )}
                    {selected.childCount === 0 && (
                      <p className="helper">
                        No visited child relationship is recorded for this
                        article.
                      </p>
                    )}
                  </div>
                </section>

                <section
                  className="inspector-options"
                  aria-labelledby="observed-links-title"
                >
                  <div className="inspector-section-heading">
                    <div>
                      <p className="eyebrow">RECORDED EVIDENCE</p>
                      <h3 id="observed-links-title">
                        Observed hyperlinks{' '}
                        <small>
                          ({selected.outgoingOptionCount ?? 'count unavailable'}
                          )
                        </small>
                      </h3>
                    </div>
                    <p className="helper">
                      Original extraction order is preserved. Search and filters
                      read the stored run record; they do not request article
                      pages.
                    </p>
                  </div>
                  <div className="inspector-filters">
                    <label>
                      Search observed links
                      <input
                        type="search"
                        value={optionSearch}
                        onChange={(event) => {
                          setOptionSearch(event.target.value);
                          setOptionPage(0);
                        }}
                        placeholder="Search label, title or context"
                      />
                    </label>
                    <label>
                      Link status
                      <select
                        value={optionFilter}
                        onChange={(event) => {
                          setOptionFilter(
                            event.target.value as typeof optionFilter,
                          );
                          setOptionPage(0);
                        }}
                      >
                        <option value="all">All recorded links</option>
                        <option value="visited">Visited links</option>
                        <option value="not-visited">Not visited links</option>
                      </select>
                    </label>
                  </div>
                  {optionError ? (
                    <div className="inspector-state error-state" role="alert">
                      <p>
                        Recorded hyperlinks could not be loaded: {optionError}
                      </p>
                      <button
                        className="secondary small"
                        type="button"
                        onClick={() =>
                          void loadOptions(selected.nodeId, null).catch(
                            () => undefined,
                          )
                        }
                      >
                        Retry
                      </button>
                    </div>
                  ) : optionsNodeId !== selected.nodeId ||
                    (optionLoading && options.length === 0) ? (
                    <p className="inspector-state" role="status">
                      Loading recorded hyperlinks…
                    </p>
                  ) : optionsTotal === 0 ? (
                    <p className="inspector-state">
                      {selected.extractionState === 'uninspected'
                        ? 'No hyperlink extraction was recorded for this article.'
                        : selected.extractionState === 'failed'
                          ? 'Hyperlink extraction failed for this article.'
                          : 'No recorded hyperlinks are available for this article.'}
                    </p>
                  ) : filteredOptions.length === 0 && optionLoading ? (
                    <p className="inspector-state" role="status">
                      Searching all recorded hyperlink pages…
                    </p>
                  ) : filteredOptions.length === 0 ? (
                    <p className="inspector-state">
                      No recorded hyperlinks match this search and status
                      filter.
                    </p>
                  ) : (
                    <>
                      {optionSearch.trim() && optionLoading && (
                        <p className="inspector-progress" role="status">
                          Searching all recorded hyperlink pages…
                        </p>
                      )}
                      <ol className="option-list full-option-list">
                        {filteredOptions
                          .slice(optionPage * 5, optionPage * 5 + 5)
                          .map((option) => {
                            const visited =
                              option.status === 'child_visit' ||
                              option.status === 'already_visited';
                            return (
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
                                <div className="option-state-stack">
                                  <span
                                    className={`status-pill ${option.status}`}
                                  >
                                    {option.status.replaceAll('_', ' ')}
                                  </span>
                                  <span
                                    className={
                                      visited
                                        ? 'visited-evidence'
                                        : 'unvisited-evidence'
                                    }
                                  >
                                    {visited ? 'Visited' : 'Not visited'}
                                  </span>
                                </div>
                                <div className="option-evidence">
                                  <a
                                    href={option.safeClickUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {option.observedLabel ||
                                      option.targetReference}
                                  </a>
                                  <small>
                                    {option.targetPageId
                                      ? (nodeById.get(option.targetPageId)
                                          ?.article.title ??
                                        option.targetReference)
                                      : 'Target not resolved'}
                                  </small>
                                  {option.context && (
                                    <small>{option.context}</small>
                                  )}
                                  {option.relevance && (
                                    <small className="relevance-details">
                                      Guided priority #
                                      {option.relevance.guidedOrder} · score{' '}
                                      {option.relevance.score}/1000 ·{' '}
                                      {relevanceDescription(option)}
                                    </small>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                      </ol>
                      {Math.max(optionsTotal, filteredOptions.length) > 5 && (
                        <div className="pager inspector-pager">
                          <button
                            className="secondary small"
                            type="button"
                            disabled={optionPage === 0}
                            onClick={() =>
                              setOptionPage((page) => Math.max(0, page - 1))
                            }
                          >
                            Previous
                          </button>
                          <span>
                            {filteredOptions.length === 0
                              ? 0
                              : optionPage * 5 + 1}
                            –
                            {Math.min(
                              optionPage * 5 + 5,
                              filteredOptions.length,
                            )}{' '}
                            of{' '}
                            {optionSearch.trim() || optionFilter !== 'all'
                              ? filteredOptions.length
                              : optionsTotal}
                          </span>
                          <button
                            className="secondary small"
                            type="button"
                            disabled={
                              optionLoading ||
                              (optionPage * 5 + 5 >= filteredOptions.length &&
                                (optionSearch.trim() !== '' ||
                                  optionFilter !== 'all' ||
                                  !optionCursor))
                            }
                            onClick={() => {
                              if (
                                optionPage * 5 + 5 >= options.length &&
                                optionCursor &&
                                !optionSearch.trim() &&
                                optionFilter === 'all'
                              ) {
                                void loadOptions(
                                  selected.nodeId,
                                  optionCursor,
                                  false,
                                  false,
                                )
                                  .then((page) => {
                                    if (page)
                                      setOptionPage((current) => current + 1);
                                  })
                                  .catch(() => undefined);
                              } else setOptionPage((page) => page + 1);
                            }}
                          >
                            Next
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </section>
              </div>
            </section>
          </div>,
          document.body,
        )}
    </>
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
  onViewportReady,
  onFocus,
}: {
  sourceNodeId: string | null;
  currentNodeId: string | null;
  targetNodeId: string | null;
  nodeCount: number;
  isTerminal: boolean;
  hasManuallyMoved: boolean;
  followCurrent: boolean;
  onViewportReady: (actions: ViewportActions) => void;
  onFocus: (nodeId: string) => void;
}) {
  const { fitView, getNode, getViewport, setCenter, setViewport } =
    useReactFlow();
  const fitState = useRef<'pending' | 'initial' | 'terminal'>('pending');
  useEffect(() => {
    onViewportReady({ getViewport, setViewport });
  }, [getViewport, onViewportReady, setViewport]);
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
