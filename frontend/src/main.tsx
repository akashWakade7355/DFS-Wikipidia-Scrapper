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
import {
  appendTreeLayout,
  emptyTreeLayout,
  type TreeLayoutState,
} from './tree-layout';
import { getTreePathHighlight, navigationEdgeKey } from './tree-path-highlight';
import './style.css';

const API = '/api';
const PAGE_SIZE = 50;
const TREE_PAGE_SIZE = 200;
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
  centerNode: (nodeId: string | null) => void;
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

async function scanOptionBatch(
  jobId: string,
  nodeId: string,
  query: string,
  filter: 'all' | 'visited' | 'not-visited',
  startCursor: string | null,
  signal: AbortSignal,
): Promise<{
  options: LinkOption[];
  nextCursor: string | null;
  totalCount: number;
}> {
  const matches: LinkOption[] = [];
  let cursor = startCursor;
  let totalCount = 0;
  do {
    const page = await request<Page<LinkOption>>(
      pageUrl(
        `${API}/runs/${jobId}/nodes/${encodeURIComponent(nodeId)}/options`,
        cursor,
      ),
      { signal },
    );
    totalCount = page.totalCount;
    for (const option of page.items) {
      const visited =
        option.status === 'child_visit' || option.status === 'already_visited';
      if (filter === 'visited' && !visited) continue;
      if (filter === 'not-visited' && visited) continue;
      if (
        query &&
        ![option.observedLabel, option.targetReference, option.context].some(
          (value) => value?.toLocaleLowerCase().includes(query),
        )
      ) {
        continue;
      }
      matches.push(option);
    }
    cursor = page.nextCursor;
  } while (cursor && matches.length < PAGE_SIZE);

  return { options: matches, nextCursor: cursor, totalCount };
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
  const [treeCursor, setTreeCursor] = useState<string | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [treeError, setTreeError] = useState('');
  const [treeSearch, setTreeSearch] = useState('');
  const [treePositions, setTreePositions] = useState(
    () => new Map<string, { x: number; y: number }>(),
  );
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
  const [optionBatchStartCursor, setOptionBatchStartCursor] = useState<
    string | null
  >(null);
  const [optionBatchOffset, setOptionBatchOffset] = useState(0);
  const [optionBatchHistory, setOptionBatchHistory] = useState<
    Array<{ cursor: string | null; offset: number }>
  >([]);
  const [optionLoading, setOptionLoading] = useState(false);
  const [optionError, setOptionError] = useState('');
  const [optionSearch, setOptionSearch] = useState('');
  const [optionFilter, setOptionFilter] = useState<
    'all' | 'visited' | 'not-visited'
  >('all');
  const [optionSearchCursor, setOptionSearchCursor] = useState<string | null>(
    null,
  );
  const [optionSearchStartCursor, setOptionSearchStartCursor] = useState<
    string | null
  >(null);
  const [optionSearchHasMore, setOptionSearchHasMore] = useState(false);
  const [optionSearchOffset, setOptionSearchOffset] = useState(0);
  const [optionSearchHistory, setOptionSearchHistory] = useState<
    Array<{ cursor: string | null; offset: number }>
  >([]);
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
  const runRefreshGeneration = useRef(0);
  const treeJobId = useRef<string | null>(null);
  const treeNodesRef = useRef<Article[]>([]);
  const treeIndexRef = useRef(new Map<string, number>());
  const treeLayoutRef = useRef<TreeLayoutState>(emptyTreeLayout());
  const treeCursorRef = useRef<string | null>(null);
  const treePathStepsRef = useRef<NavigationPath['steps']>([]);
  const treePathCursorRef = useRef<string | null>(null);
  const returnCueTimer = useRef<number | null>(null);
  const optionLoadGeneration = useRef(0);
  const optionSearchGeneration = useRef(0);
  const optionSearchAbort = useRef<AbortController | null>(null);
  const optionSearchMode = useRef(false);
  const optionExtractionSequence = useRef(0);
  const inspectorCloseButton = useRef<HTMLButtonElement | null>(null);
  const inspectorDialog = useRef<HTMLElement | null>(null);
  const inspectorTrigger = useRef<HTMLButtonElement | null>(null);
  const viewportSnapshot = useRef<ViewportSnapshot | null>(null);
  const viewportActions = useRef<ViewportActions | null>(null);
  const active = job !== null && ['running', 'validating'].includes(job.state);

  const resetTree = useCallback((jobId: string | null) => {
    treeJobId.current = jobId;
    treeNodesRef.current = [];
    treeIndexRef.current = new Map();
    treeLayoutRef.current = emptyTreeLayout();
    treeCursorRef.current = null;
    setNodes([]);
    setTreePositions(new Map());
    setTreeTotal(0);
    setTreeCursor(null);
    setTreeError('');
    setTreeSearch('');
    treePathStepsRef.current = [];
    treePathCursorRef.current = null;
  }, []);

  const applyTreePage = useCallback(
    (jobId: string, pageNodes: Article[]) => {
      if (treeJobId.current !== jobId) resetTree(jobId);
      const current = treeNodesRef.current;
      const next = [...current];
      const appended: Article[] = [];
      for (const node of pageNodes) {
        const existingIndex = treeIndexRef.current.get(node.nodeId);
        if (existingIndex === undefined) {
          treeIndexRef.current.set(node.nodeId, next.length);
          next.push(node);
          appended.push(node);
        } else {
          next[existingIndex] = node;
        }
      }
      if (appended.length > 0) {
        treeLayoutRef.current = appendTreeLayout(
          treeLayoutRef.current,
          appended,
        );
      }
      treeNodesRef.current = next;
      setNodes(next);
      if (appended.length > 0) {
        setTreePositions(new Map(treeLayoutRef.current.positions));
      }
    },
    [resetTree],
  );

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

  const refreshRun = useCallback(
    async (jobId: string) => {
      const generation = ++runRefreshGeneration.current;
      const summary = await request<RunResponse>(`${API}/runs/${jobId}`);
      if (generation !== runRefreshGeneration.current) return;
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
        pageUrl(`${API}/runs/${jobId}/tree`, null, TREE_PAGE_SIZE),
      );
      if (generation !== runRefreshGeneration.current) return;
      const parsedTreeNodes = tree.items.map((item) =>
        ArticleNodeSchema.parse(item),
      );
      const previouslyLoaded =
        treeJobId.current === jobId ? treeNodesRef.current.length : 0;
      applyTreePage(jobId, parsedTreeNodes);
      setTreeTotal(tree.totalCount);
      if (
        previouslyLoaded <= parsedTreeNodes.length ||
        !treeCursorRef.current
      ) {
        treeCursorRef.current = tree.nextCursor;
        setTreeCursor(tree.nextCursor);
      }
      if (historyJobId.current !== jobId) {
        const eventPage = await request<Page<TraversalEvent>>(
          pageUrl(`${API}/runs/${jobId}/history`, null, 200),
        );
        if (generation !== runRefreshGeneration.current) return;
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
        if (generation !== runRefreshGeneration.current) return;
        setPath(result);
        setPathPage(result.steps.items);
        setPathTotal(result.steps.totalCount);
        setPathCursor(result.steps.nextCursor);
        const highlightSteps = [...result.steps.items];
        let highlightCursor = result.steps.nextCursor;
        const highlightLimit = Math.min(
          result.pathClickCount,
          Math.max(0, treeNodesRef.current.length - 1),
        );
        while (highlightCursor && highlightSteps.length < highlightLimit) {
          const nextPage = await request<
            Omit<NavigationPath, 'steps'> & {
              steps: Page<NavigationPath['steps'][number]>;
            }
          >(
            pageUrl(
              `${API}/runs/${jobId}/path`,
              highlightCursor,
              Math.min(PAGE_SIZE, highlightLimit - highlightSteps.length),
            ),
          );
          if (generation !== runRefreshGeneration.current) return;
          highlightSteps.push(...nextPage.steps.items);
          highlightCursor = nextPage.steps.nextCursor;
        }
        const loadedHighlightSteps = highlightSteps.slice(0, highlightLimit);
        treePathStepsRef.current = loadedHighlightSteps;
        treePathCursorRef.current = highlightCursor;
        setTreePathSteps(loadedHighlightSteps);
        setPathUnavailable(null);
      } else if (!['running', 'validating'].includes(summary.job.state)) {
        try {
          await request(`${API}/runs/${jobId}/path`);
          if (generation !== runRefreshGeneration.current) return;
        } catch (caught) {
          if (generation !== runRefreshGeneration.current) return;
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
        treePathStepsRef.current = [];
        treePathCursorRef.current = null;
        setTreePathSteps([]);
      }
    },
    [applyTreePage],
  );

  const loadMoreTree = useCallback(async (): Promise<boolean> => {
    const jobId = job?.jobId;
    const cursor = treeCursorRef.current;
    if (!jobId || !cursor || treeLoading) return false;
    setTreeLoading(true);
    setTreeError('');
    try {
      const page = await request<Page<Article>>(
        pageUrl(`${API}/runs/${jobId}/tree`, cursor, TREE_PAGE_SIZE),
      );
      if (treeJobId.current !== jobId) return false;
      const parsedNodes = page.items.map((item) =>
        ArticleNodeSchema.parse(item),
      );
      applyTreePage(jobId, parsedNodes);
      setTreeTotal((current) => Math.max(current, page.totalCount));
      treeCursorRef.current = page.nextCursor;
      setTreeCursor(page.nextCursor);

      if (path) {
        let steps = [...treePathStepsRef.current];
        let pathCursor = treePathCursorRef.current;
        const highlightLimit = Math.min(
          path.pathClickCount,
          Math.max(0, treeNodesRef.current.length - 1),
        );
        while (pathCursor && steps.length < highlightLimit) {
          const nextPage = await request<
            Omit<NavigationPath, 'steps'> & {
              steps: Page<NavigationPath['steps'][number]>;
            }
          >(
            pageUrl(
              `${API}/runs/${jobId}/path`,
              pathCursor,
              Math.min(PAGE_SIZE, highlightLimit - steps.length),
            ),
          );
          if (treeJobId.current !== jobId) return false;
          steps.push(...nextPage.steps.items);
          pathCursor = nextPage.steps.nextCursor;
        }
        steps = steps.slice(0, highlightLimit);
        treePathStepsRef.current = steps;
        treePathCursorRef.current = pathCursor;
        setTreePathSteps(steps);
      }
      return parsedNodes.length > 0;
    } catch (caught) {
      setTreeError(
        caught instanceof Error
          ? caught.message
          : 'Recorded articles could not be loaded',
      );
      return false;
    } finally {
      setTreeLoading(false);
    }
  }, [applyTreePage, job?.jobId, path, treeLoading]);

  const [destinationJumpLoading, setDestinationJumpLoading] = useState(false);
  const jumpToDestination = useCallback(async () => {
    if (!path || !job) return;
    setDestinationJumpLoading(true);
    setTreeError('');
    try {
      while (
        !treeNodesRef.current.some(
          (node) => node.article.pageId === path.target.pageId,
        ) &&
        treeCursorRef.current
      ) {
        if (!(await loadMoreTree())) break;
      }
      const destination = treeNodesRef.current.find(
        (node) => node.article.pageId === path.target.pageId,
      );
      if (!destination) {
        setTreeError(
          'The recorded destination is not available in the loaded tree pages.',
        );
        return;
      }
      setSelectedId(destination.nodeId);
      setFollowCurrent(false);
      setHasManuallyMoved(true);
      window.requestAnimationFrame(() =>
        viewportActions.current?.centerNode(destination.nodeId),
      );
    } finally {
      setDestinationJumpLoading(false);
    }
  }, [job, loadMoreTree, path]);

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
      resetPage = true,
      resetBatch = true,
    ) => {
      const jobId = job?.jobId;
      if (!jobId) return null;
      const generation = ++optionLoadGeneration.current;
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
        setOptions(page.items);
        setOptionCursor(page.nextCursor);
        setOptionsTotal(page.totalCount);
        setOptionsNodeId(nodeId);
        if (resetBatch) {
          setOptionBatchStartCursor(cursor);
          setOptionBatchOffset(0);
          setOptionBatchHistory([]);
        }
        if (resetPage) setOptionPage(0);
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

  const loadNextOptionPage = useCallback(async () => {
    const jobId = job?.jobId;
    if (!jobId || !selectedId || !optionCursor || optionLoading) return;
    const cursor = optionCursor;
    const generation = ++optionLoadGeneration.current;
    setOptionLoading(true);
    setOptionError('');
    try {
      const page = await request<Page<LinkOption>>(
        pageUrl(
          `${API}/runs/${jobId}/nodes/${encodeURIComponent(selectedId)}/options`,
          cursor,
        ),
      );
      if (generation !== optionLoadGeneration.current) return;
      setOptionBatchHistory((history) => [
        ...history,
        { cursor: optionBatchStartCursor, offset: optionBatchOffset },
      ]);
      setOptionBatchStartCursor(cursor);
      setOptionBatchOffset((offset) => offset + options.length);
      setOptions(page.items);
      setOptionCursor(page.nextCursor);
      setOptionsTotal(page.totalCount);
      setOptionsNodeId(selectedId);
      setOptionPage(0);
    } catch (caught) {
      if (generation === optionLoadGeneration.current) {
        setOptionError(
          caught instanceof Error ? caught.message : String(caught),
        );
      }
    } finally {
      if (generation === optionLoadGeneration.current) setOptionLoading(false);
    }
  }, [
    job?.jobId,
    optionBatchOffset,
    optionBatchStartCursor,
    optionCursor,
    optionLoading,
    options.length,
    selectedId,
  ]);

  const loadPreviousOptionPage = useCallback(async () => {
    const jobId = job?.jobId;
    const previous = optionBatchHistory.at(-1);
    if (!jobId || !selectedId || !previous || optionLoading) return;
    const generation = ++optionLoadGeneration.current;
    setOptionLoading(true);
    setOptionError('');
    try {
      const page = await request<Page<LinkOption>>(
        pageUrl(
          `${API}/runs/${jobId}/nodes/${encodeURIComponent(selectedId)}/options`,
          previous.cursor,
        ),
      );
      if (generation !== optionLoadGeneration.current) return;
      setOptionBatchHistory((history) => history.slice(0, -1));
      setOptionBatchStartCursor(previous.cursor);
      setOptionBatchOffset(previous.offset);
      setOptions(page.items);
      setOptionCursor(page.nextCursor);
      setOptionsTotal(page.totalCount);
      setOptionsNodeId(selectedId);
      setOptionPage(Math.max(0, Math.ceil(page.items.length / 5) - 1));
    } catch (caught) {
      if (generation === optionLoadGeneration.current) {
        setOptionError(
          caught instanceof Error ? caught.message : String(caught),
        );
      }
    } finally {
      if (generation === optionLoadGeneration.current) setOptionLoading(false);
    }
  }, [job?.jobId, optionBatchHistory, optionLoading, selectedId]);

  const loadNextOptionMatchBatch = useCallback(async () => {
    const jobId = job?.jobId;
    if (!jobId || !selectedId || !optionSearchCursor || optionLoading) return;
    optionSearchAbort.current?.abort();
    const controller = new AbortController();
    optionSearchAbort.current = controller;
    const generation = ++optionSearchGeneration.current;
    const startCursor = optionSearchCursor;
    setOptionLoading(true);
    setOptionError('');
    try {
      const batch = await scanOptionBatch(
        jobId,
        selectedId,
        optionSearch.trim().toLocaleLowerCase(),
        optionFilter,
        startCursor,
        controller.signal,
      );
      if (generation !== optionSearchGeneration.current) return;
      setOptionSearchHistory((history) => [
        ...history,
        { cursor: optionSearchStartCursor, offset: optionSearchOffset },
      ]);
      setOptionSearchStartCursor(startCursor);
      setOptionSearchOffset((offset) => offset + options.length);
      setOptions(batch.options);
      setOptionsNodeId(selectedId);
      setOptionsTotal(batch.totalCount);
      setOptionCursor(batch.nextCursor);
      setOptionSearchCursor(batch.nextCursor);
      setOptionSearchHasMore(batch.nextCursor !== null);
      setOptionPage(0);
    } catch (caught) {
      if (
        generation === optionSearchGeneration.current &&
        !controller.signal.aborted
      ) {
        setOptionError(
          caught instanceof Error ? caught.message : String(caught),
        );
      }
    } finally {
      if (generation === optionSearchGeneration.current)
        setOptionLoading(false);
    }
  }, [
    job?.jobId,
    optionFilter,
    optionLoading,
    optionSearch,
    optionSearchCursor,
    optionSearchOffset,
    optionSearchStartCursor,
    options.length,
    selectedId,
  ]);

  const loadPreviousOptionMatchBatch = useCallback(async () => {
    const jobId = job?.jobId;
    const previous = optionSearchHistory.at(-1);
    if (!jobId || !selectedId || !previous || optionLoading) return;
    optionSearchAbort.current?.abort();
    const controller = new AbortController();
    optionSearchAbort.current = controller;
    const generation = ++optionSearchGeneration.current;
    setOptionLoading(true);
    setOptionError('');
    try {
      const batch = await scanOptionBatch(
        jobId,
        selectedId,
        optionSearch.trim().toLocaleLowerCase(),
        optionFilter,
        previous.cursor,
        controller.signal,
      );
      if (generation !== optionSearchGeneration.current) return;
      setOptionSearchHistory((history) => history.slice(0, -1));
      setOptionSearchStartCursor(previous.cursor);
      setOptionSearchOffset(previous.offset);
      setOptions(batch.options);
      setOptionsNodeId(selectedId);
      setOptionsTotal(batch.totalCount);
      setOptionCursor(batch.nextCursor);
      setOptionSearchCursor(batch.nextCursor);
      setOptionSearchHasMore(batch.nextCursor !== null);
      setOptionPage(0);
    } catch (caught) {
      if (
        generation === optionSearchGeneration.current &&
        !controller.signal.aborted
      ) {
        setOptionError(
          caught instanceof Error ? caught.message : String(caught),
        );
      }
    } finally {
      if (generation === optionSearchGeneration.current)
        setOptionLoading(false);
    }
  }, [
    job?.jobId,
    optionFilter,
    optionLoading,
    optionSearch,
    optionSearchHistory,
    selectedId,
  ]);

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
        if (!['running', 'validating'].includes(snapshot.job.state)) {
          void refreshRun(snapshot.job.jobId).catch((caught: unknown) =>
            setError(caught instanceof Error ? caught.message : String(caught)),
          );
        }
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
    optionSearchMode.current = false;
    void loadOptions(selectedId, null).catch(() => undefined);
  }, [inspectorOpen, job?.jobId, selectedId, loadOptions]);

  useEffect(() => {
    if (!inspectorOpen || !job || !selectedId) return;
    const query = optionSearch.trim().toLocaleLowerCase();
    if (!query && optionFilter === 'all') {
      const wasSearching = optionSearchMode.current;
      optionSearchMode.current = false;
      optionSearchAbort.current?.abort();
      if (wasSearching) {
        setOptionPage(0);
        void loadOptions(selectedId, null).catch(() => undefined);
      }
      return;
    }

    optionSearchMode.current = true;
    optionSearchAbort.current?.abort();
    const controller = new AbortController();
    optionSearchAbort.current = controller;
    optionLoadGeneration.current += 1;
    const generation = ++optionSearchGeneration.current;
    let timer = 0;
    setOptions([]);
    setOptionSearchStartCursor(null);
    setOptionSearchCursor(null);
    setOptionSearchHasMore(false);
    setOptionSearchOffset(0);
    setOptionSearchHistory([]);
    setOptionCursor(null);
    setOptionBatchStartCursor(null);
    setOptionBatchOffset(0);
    setOptionBatchHistory([]);
    setOptionPage(0);
    setOptionsNodeId(selectedId);
    setOptionLoading(true);
    timer = window.setTimeout(() => {
      void scanOptionBatch(
        job.jobId,
        selectedId,
        query,
        optionFilter,
        null,
        controller.signal,
      )
        .then((batch) => {
          if (generation !== optionSearchGeneration.current) return;
          setOptions(batch.options);
          setOptionsTotal(batch.totalCount);
          setOptionCursor(batch.nextCursor);
          setOptionSearchCursor(batch.nextCursor);
          setOptionSearchHasMore(batch.nextCursor !== null);
        })
        .catch((caught: unknown) => {
          if (
            generation === optionSearchGeneration.current &&
            !controller.signal.aborted
          ) {
            setOptionError(
              caught instanceof Error ? caught.message : String(caught),
            );
          }
        })
        .finally(() => {
          if (generation === optionSearchGeneration.current) {
            setOptionLoading(false);
          }
        });
    }, 140);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      if (optionSearchAbort.current === controller) {
        optionSearchAbort.current = null;
      }
    };
  }, [
    inspectorOpen,
    job?.jobId,
    loadOptions,
    optionFilter,
    optionSearch,
    selectedId,
  ]);

  useEffect(() => {
    if (
      !inspectorOpen ||
      !active ||
      !optionCue ||
      optionCue.nodeId !== selectedId ||
      optionSearch.trim() ||
      optionFilter !== 'all'
    ) {
      return;
    }
    void loadOptions(selectedId, optionBatchStartCursor, false, false).catch(
      () => undefined,
    );
  }, [
    active,
    inspectorOpen,
    loadOptions,
    optionCue,
    optionBatchStartCursor,
    optionFilter,
    optionSearch,
    selectedId,
  ]);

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
      optionSearch.trim() ||
      optionFilter !== 'all' ||
      !selectedOptionsExtraction ||
      selectedOptionsExtraction.sequence <= optionExtractionSequence.current
    ) {
      return;
    }
    optionExtractionSequence.current = selectedOptionsExtraction.sequence;
    void loadOptions(selectedId, optionBatchStartCursor, false, false).catch(
      () => undefined,
    );
  }, [
    active,
    inspectorOpen,
    loadOptions,
    selectedId,
    optionBatchStartCursor,
    optionFilter,
    optionSearch,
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
  const treeSearchMatches = useMemo(() => {
    const query = treeSearch.trim().toLocaleLowerCase();
    if (!query) return [];
    return nodes
      .filter((node) => node.article.title.toLocaleLowerCase().includes(query))
      .slice(0, 5);
  }, [nodes, treeSearch]);
  const nodeById = useMemo(
    () => new Map(nodes.map((node) => [node.nodeId, node])),
    [nodes],
  );
  const graph = useMemo(() => {
    const pathHighlight = getTreePathHighlight(
      path,
      treePathSteps,
      new Set(nodes.map((node) => node.nodeId)),
    );
    const flowNodes: Node<{ label: ReactNode }>[] = nodes.map((node) => ({
      id: node.nodeId,
      position: treePositions.get(node.nodeId) ?? { x: 0, y: 0 },
      ariaLabel: `${node.article.title}, level ${node.depth + 1}, ${node.status}`,
      // The button inside the React Flow node is the keyboard target. Keeping
      // the wrapper non-focusable avoids React Flow auto-panning/remounting the
      // focused button when a user reaches an off-screen article by keyboard.
      focusable: false,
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
    const flowEdges: Edge[] = nodes
      .filter((node) => node.parentId && treePositions.has(node.parentId))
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
  }, [
    entryCue,
    nodes,
    path,
    returnCue,
    selectedId,
    treePathSteps,
    treePositions,
  ]);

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
      resetTree(result.job.jobId);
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
    resetTree(null);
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

  const focusTreeNode = useCallback((nodeId: string) => {
    setSelectedId(nodeId);
    setFollowCurrent(false);
    setHasManuallyMoved(true);
    window.requestAnimationFrame(() =>
      viewportActions.current?.centerNode(nodeId),
    );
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
                  {path && (
                    <button
                      className="secondary small"
                      type="button"
                      disabled={destinationJumpLoading || treeLoading}
                      onClick={() => void jumpToDestination()}
                    >
                      {destinationJumpLoading
                        ? 'Loading destination…'
                        : 'Jump to destination'}
                    </button>
                  )}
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
                {graph.total < treeTotal && (
                  <p className="helper">
                    {treeTotal - graph.total} recorded article(s) are not yet
                    loaded into the canvas. Load them in bounded pages to
                    explore the complete recorded tree.
                  </p>
                )}
                {path && graph.hiddenPathArticleCount > 0 && (
                  <p className="helper" role="status">
                    {graph.hiddenPathArticleCount} of {path.pathClickCount + 1}{' '}
                    recorded path articles are outside the loaded canvas pages.
                    The exact path below retains every observed step; loading
                    more recorded articles extends path highlighting.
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
                    <label className="tree-search">
                      Find loaded article
                      <input
                        type="search"
                        aria-label="Find loaded article"
                        value={treeSearch}
                        onChange={(event) => setTreeSearch(event.target.value)}
                        placeholder="Search title"
                      />
                    </label>
                    {treeSearch.trim() && (
                      <div className="tree-search-results" role="status">
                        {treeSearchMatches.length > 0 ? (
                          treeSearchMatches.map((node) => (
                            <button
                              className="secondary small"
                              type="button"
                              key={node.nodeId}
                              onClick={() => {
                                setTreeSearch('');
                                focusTreeNode(node.nodeId);
                              }}
                            >
                              {node.article.title} · depth {node.depth}
                            </button>
                          ))
                        ) : (
                          <span>
                            No loaded article matches. Load more recorded
                            articles to continue searching.
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <ReactFlow
                    nodes={graph.flowNodes}
                    edges={graph.flowEdges}
                    onlyRenderVisibleElements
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
                {(treeCursor || graph.total < treeTotal) && (
                  <div className="tree-pagination">
                    <button
                      className="secondary"
                      type="button"
                      disabled={treeLoading || !treeCursor}
                      onClick={() => void loadMoreTree()}
                    >
                      {treeLoading
                        ? 'Loading recorded articles…'
                        : `Load next ${Math.min(TREE_PAGE_SIZE, Math.max(1, treeTotal - graph.total))} recorded articles`}
                    </button>
                  </div>
                )}
                {treeError && (
                  <p className="error" role="alert">
                    {treeError}
                  </p>
                )}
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
                            disabled={
                              optionLoading ||
                              (optionPage === 0 &&
                                (optionSearch.trim() || optionFilter !== 'all'
                                  ? optionSearchHistory.length === 0
                                  : optionBatchHistory.length === 0))
                            }
                            onClick={() => {
                              if (optionPage > 0) {
                                setOptionPage((page) => Math.max(0, page - 1));
                              } else if (
                                optionSearch.trim() ||
                                optionFilter !== 'all'
                              ) {
                                void loadPreviousOptionMatchBatch();
                              } else void loadPreviousOptionPage();
                            }}
                          >
                            Previous
                          </button>
                          <span>
                            {filteredOptions.length === 0
                              ? 0
                              : optionSearch.trim() || optionFilter !== 'all'
                                ? optionSearchOffset + optionPage * 5 + 1
                                : optionBatchOffset + optionPage * 5 + 1}
                            –
                            {Math.min(
                              optionSearch.trim() || optionFilter !== 'all'
                                ? optionSearchOffset + optionPage * 5 + 5
                                : optionBatchOffset + optionPage * 5 + 5,
                              optionSearch.trim() || optionFilter !== 'all'
                                ? optionSearchOffset + filteredOptions.length
                                : optionBatchOffset + filteredOptions.length,
                            )}{' '}
                            of{' '}
                            {optionSearch.trim() || optionFilter !== 'all'
                              ? `${optionSearchOffset + filteredOptions.length}${optionSearchHasMore ? '+' : ''}`
                              : optionsTotal}
                          </span>
                          <button
                            className="secondary small"
                            type="button"
                            disabled={
                              optionLoading ||
                              (optionPage * 5 + 5 >= filteredOptions.length &&
                                (optionSearch.trim() || optionFilter !== 'all'
                                  ? !optionSearchHasMore
                                  : !optionCursor))
                            }
                            onClick={() => {
                              if (
                                optionPage * 5 + 5 >= filteredOptions.length &&
                                (optionSearch.trim() || optionFilter !== 'all')
                              ) {
                                void loadNextOptionMatchBatch();
                                return;
                              }
                              if (
                                optionPage * 5 + 5 >= options.length &&
                                optionCursor &&
                                !optionSearch.trim() &&
                                optionFilter === 'all'
                              ) {
                                void loadNextOptionPage();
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
    onViewportReady({ getViewport, setViewport, centerNode });
  }, [centerNode, getViewport, onViewportReady, setViewport]);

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
