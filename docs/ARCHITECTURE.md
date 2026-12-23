# WikiPath — Technical Architecture

| Field | Value |
|---|---|
| Document | ARCHITECTURE.md |
| Version | 1.9 |
| Status | Performance Modules 1–5 and UI Modules 1–4 validated; local-only readiness |
| Requirements baseline | PRD.md v1.9 |
| Scope | P0 source-to-destination Guided DFS only |
| Approach | Single TypeScript application with separated frontend, backend and shared contracts |

> This document defines how to build the approved requirements. It is a planning document, not application code. DESIGN.md will define the specific screens, styling and visual interactions; RULES.md and TASKS.md will define implementation rules and sequencing.

## 1. Architectural goals and fixed constraints

- Require both source and destination English Wikipedia article URLs. No source-only search, BFS, account system or paid API dependency in the MVP.
- Implement deterministic Guided depth-first traversal of eligible article links. Relevance scores rank local observations, original document order breaks ties, and the first canonical destination reached ends the search. Guided ranking does not guarantee the shortest path.
- Preserve the DFS exploration tree, outgoing link options, ordered backtracking events and exact click hierarchy as distinct data products.
- Run long searches outside the frontend rendering lifecycle; supply real-time metrics, cancellation and inspectable partial results.
- Support a 100,000-unique-article configurable algorithm ceiling, while separately bounding live data-source access. A large controlled fixture is required; a 100,000-page live crawl is not assumed safe or feasible.
- Keep the architecture small enough for a student to implement, understand, test and run locally without external infrastructure.
- Do not change PRD metric or success definitions to accommodate a particular library or implementation shortcut.

## 2. Approved technology stack

| Layer | Technology | Reason |
|---|---|---|
| Language | TypeScript across frontend, backend, the DFS engine and shared contracts | Consistent types for article IDs, events, options and result states; one primary project language. No C/C++ bridge or second DFS runtime in P0. |
| Runtime | Node.js supported LTS compatible with locked dependencies | Standard server runtime, native asynchronous HTTP and cancellation; verify supported versions before scaffolding. |
| Frontend | React + Vite | A lightweight, component-based single-page frontend for the search workspace. |
| Styling | Tailwind CSS plus targeted CSS for graph and accessibility | Flexible implementation of DESIGN.md without requiring a full UI kit. Exact visual design is deferred. |
| Graph visualization | React Flow (@xyflow/react) with a deterministic bounded tree layout | Custom article nodes, edges, graph navigation and selection. Do not send or lay out the full 100,000-node graph. |
| Backend | Node.js + Express | Small REST/SSE server; explicit separation of routes, search orchestration and graph algorithm. |
| Wikipedia data | MediaWiki Action API + Cheerio HTML parser | Official API for identity resolution and rendered article content; parse eligible anchors in DOM order rather than an alphabetically ordered link list. |
| Runtime state | In-memory job store, bounded cache and event log | No mandatory database, account or persistence across restarts for P0; clear limits and expiry. |
| Realtime | Server-Sent Events (SSE) plus REST controls | One-way progress stream; normal HTTP for starting, cancelling and inspecting runs. |
| Validation | Shared TypeScript schemas (e.g., Zod) plus server-domain validation | Validate all external and client payloads at runtime, not just compile time. |
| Testing | Vitest, fixture provider, Supertest and Playwright | Deterministic graph/HTML fixtures, API integration and end-to-end UI checks. |
| Package manager | npm workspaces + committed lockfile | One repository and reproducible dependency installation. |

Exact dependency versions are deliberately deferred to scaffolding. Use currently supported and mutually compatible releases, pin versions and commit the lockfile. A simple SQLite cache or disk-backed job store can be introduced only if controlled tests show memory/retention needs that the bounded in-memory design cannot support, and after documenting the change. No login, Redis, message broker, Kubernetes, external database or separate worker service is a P0 requirement.

## 3. System topology and deployment

```text
Browser — React/Vite
  Search form | Live progress | Exploration tree | Navigation path
          |             ^                 |
          | REST        | SSE             | paginated REST inspection
          v             |                 v
+-----------------------------------------------------------+
| Node.js / Express application (single process for MVP)     |
| Request validation -> Job manager / cancellation           |
|                    -> Iterative DFS engine                 |
|                    -> Run state, tree, events, path        |
|                    -> Graph provider interface             |
|                           |                                |
|                 Global request limiter + cache              |
+---------------------------|--------------------------------+
                            v
             English Wikipedia MediaWiki Action API

Test mode swaps in a deterministic fixture provider, not a different DFS.
```

Use one repository with frontend, backend and shared packages. During local development, Vite proxies /api to the backend so the browser uses a same-origin API. For a built MVP, Express serves the frontend static build and API from one origin. The initial deployment target is local execution; a later hosted environment must support a long-lived Node process, timely SSE streaming, cancellation and explicit resource limits. Do not assume a short-lived serverless function can safely host prolonged crawling jobs.

Public unrestricted access is not an MVP deployment requirement. Bind the local server to localhost by default. Before making the crawler publicly accessible, review infrastructure quotas, origin protections, global concurrency, abuse controls, Wikimedia access conditions, contact identification, privacy and licensing.

## 4. Wikipedia provider and link extraction

### 4.1 Provider abstraction

The DFS engine depends only on a GraphProvider contract, not on Express, React, Wikipedia HTML or a particular HTTP client. Its required operations are:
- Resolve a supplied article reference/title into a valid canonical article identity, or return a classified missing, invalid or failed resolution.
- Get an ordered list of eligible outgoing link options for a canonical article, with provenance, source data, extraction completeness and errors.
- Accept a cancellation signal and report request/cache metadata.

The original runtime baseline used MediaWikiProvider as its only runtime provider. The owner-approved Module 3 amendment below adds the source-aware KiwixGraphProvider when Kiwix is explicitly configured. FixtureProvider remains available through internal dependency injection for deterministic automated tests and stress runs; it is not selectable through the frontend or public API. Fixtures may exercise 100,000 nodes without sending network traffic. Every runtime observation discloses its actual source and, for Kiwix, its dataset snapshot. Kiwix observations are not treated as equivalent to a current Live Wikipedia observation.

### 4.2 Source and destination validation

Both inputs are mandatory. The frontend checks nonempty values and URL shape; the backend independently validates every input before traversal. Allow HTTPS on the exact en.wikipedia.org host, standard port and /wiki/<article-title> path. Reject credentials, arbitrary ports, lookalike domains, external sites, malformed encodings, empty titles and non-article routes. Ignore fragments for node identity while preserving original click hrefs. Strip tracking-only query data when normalizing an input; reject query parameters that change revision, action or article meaning unless explicitly supported later. Do not send requests to the supplied URL directly.

Construct requests only to the fixed read-only endpoint https://en.wikipedia.org/w/api.php with safely encoded allowed parameters. Avoid open-proxy behavior. Resolve normalized titles and redirects through Action API query with redirects and info; require a valid main-namespace page (ns = 0), with pageid. Known non-article namespaces and missing pages are excluded; do not reject all titles merely because they contain a colon. Page IDs, not case-insensitive raw URLs, define canonical unique visits. Persist aliases observed during each run. Resolve both source and destination before first entering the root. Missing input articles produce invalid input; a temporary provider outage produces incomplete/blocked rather than falsely making the input invalid.

### 4.3 Fetch and extract in document order

The approved retrieval strategy uses action=parse with pageid or a resolved revision (oldid) and prop=text, JSON format. This returns parsed article HTML without requiring a browser session. Take any available revision ID and retrieval time, validate the response, then parse the article-content fragment with Cheerio.

Walk eligible anchor elements in document order. The approved scope is article content and eligible content-table hyperlinks, not every clickable website element. Exclude external/interlanguage links, File/Category/Special/Talk and other non-article namespaces, citation/reference-list anchors, edit/login/history links, known red links, navigation templates, site chrome and links to the same article. Design and test selector/filter rules on saved HTML fixtures; avoid brittle assumptions about a single page template. Handle relative hrefs by resolving them against the canonical English article URL; only allow eligible article targets. No JavaScript execution, embedded-resource downloads or raw HTML rendering in the frontend.

For each qualifying anchor, record:
- source canonical ID, ordered position, original href, validated absolute click URL;
- visible link text (or genuine accessible/link label, when appropriate), section/occurrence context when available;
- normalized target reference and later canonical destination ID/redirect metadata if resolved;
- data source, article revision/retrieval time and inspection state.

Deduplicate equivalent normalized target references within a page, preserving the first eligible occurrence. Different links that redirect to the same canonical article can still be observed options until resolved; the canonical article is visited once. Preserve the first actual hyperlink used for the tree edge. Record unresolved references and later discovered missing/non-article candidates as classified options, not confirmed valid child nodes. Exclude positively known red/non-article links at extraction. Maintain separate observed-option and confirmed-status counts; if validity or extraction is uncertain, label limited/partial knowledge rather than asserting an exact count of reachable pages. Do not launch a request for every unvisited outgoing reference just to populate the tree.

Use a run-scoped snapshot: once an article's options or title resolution are recorded, reuse that observation throughout the run. Store revision and timestamp per inspected article; flag cache hits and age. A live run is not a globally frozen Wikipedia snapshot. If a page's identity changes in a conflicting way during retrieval, retry only within limits or mark the branch incomplete; do not silently invent continuity.

Validate the extraction against real small samples and deterministic HTML fixtures during implementation. API-rendered links may vary with template or revision changes; record the observed href/label and never promise an unchanged future page.

### 4.4 Responsible access and network guardrails

All live requests (including validations, redirects, retries and parsing) use one process-wide scheduler. For the initial local MVP, allow one active live run and at most one in-flight Wikimedia request globally. Use a conservative configurable minimum interval, descriptive User-Agent with project/operator contact, deduplication and bounded freshness-aware cache. Never parallelize traversal or bypass rate limits. Honor Retry-After, MediaWiki throttling/maxlag responses and other backoff requests; stop after bounded retries or a run deadline. Verify current Wikimedia access/robots and content license rules at implementation and deployment.

Proposed starter **application** safety settings (not Wikimedia limits or permission to crawl): user-selected article budget 1–100,000, default 1,000; small live-test request cap (e.g., 100 requests total), a per-request timeout (e.g., 15 seconds), conservative serial pacing (e.g., at least one second between requests, further reduced if required), and a live-run time cap (e.g., 3 minutes). The operator can lower caps, and must not raise them without reviewing applicable policy and infrastructure. Cache hits do not consume network-request budget, but visiting a canonical cached node still consumes article budget. The fixture provider supports the full algorithm budget independently of live-network limits.

Display applicable live request/time/resource constraints before Start. If an operational safety cap, unresolved failure or throttling stops the run before its article budget, return incomplete/data-source blocked with partial recorded tree, not a false limit/exhaustion result. A full live 100,000-page crawl is neither promised nor a release test.

## 5. Iterative DFS engine (TypeScript)

Implement the pure domain traversal in TypeScript in backend/src/algorithms/dfs.ts, using an explicit stack and an asynchronous provider contract. The engine is independent of React Flow, Express and storage implementation details.

### 5.1 Core state

| Structure | Contents |
|---|---|
| Visited set | Canonical page IDs entered by DFS, one entry per article. |
| Explicit stack | One frame per active article: node ID, ordered option list reference or inspection state, next option index. |
| Node/parent maps | Canonical article record, first-visit parent, incoming option ID, children in visit order, visited/exhausted/failed status, depth. |
| Option records | Observed ordered outgoing references; status: pending, considered, child visit, already visited/cycle, ineligible, or retrieval failed. |
| Event log | Monotonically ordered enter, option inspection, skip, return/backtrack, error, and completion events. |
| Metrics | Unique visits, depths, normal backtracks, failed retrievals, option counts, network requests, elapsed time. |
| Cancellation token | AbortController per job, propagated down to fetch, limiter waits and the traversal loop. |

The tree is derived from first-visit parent links; same-article and repeated/cycle edges must not create duplicate tree nodes. The event log is the source for ordered returns, not a reverse graph edge.

### 5.2 Traversal specification

1. Validate and resolve both input identities. Initialize the job, metrics and empty stack.
2. Enter the root exactly once, record its visit, depth 0 and no parent. If root is target, finish Found with zero clicks and no outgoing inspection.
3. For the current frame, retrieve its ordered outgoing link options on first expansion, unless the destination was already reached or a limit prevents further work.
4. Examine the next option in order. Resolve the reference safely if its identity is unknown. Skip confirmed ineligible or already visited canonical IDs, recording their status without adding a node; classify unresolved failures separately.
5. For an eligible new canonical article, enforce the unique-visit budget, mark visited, record the exact incoming hyperlink and parent, and push its frame. Increment distinct visit count once. Check destination immediately after entry; if found, stop before inspecting or fetching its outgoing links. The target visit at the final allowed node succeeds.
6. When a frame has no remaining eligible options and extraction was complete, mark exhausted and pop. If a parent remains, record a backtrack from child to parent and continue at the parent's next option. Failed/incomplete branches are returned from with a separate failure reason; do not label them fully exhausted.
7. Stop on Found, article limit, cancellation, provider/resource limit, or empty stack. Search exhausted is allowed only if all exploration was conclusively complete and unresolved failures cannot conceal a branch. Reconstruct a found route using the parent/incoming-option chain; verify each transition against recorded observed evidence.

Do not recurse on the JavaScript call stack, sort outgoing links, prioritize a destination-looking title, check later direct target links before their turn, switch to BFS, or search for other paths after success. DFS is about actual first-visit ordering, not merely choosing a route labelled DFS.

### 5.3 Terminal states and metrics

The job state machine is validating -> running -> one terminal state. A waiting-for-provider condition is substate/progress information, not an alternative success state. Invalid inputs may terminate from validation. Terminal states: found, limit_reached, search_exhausted, incomplete, cancelled, invalid_input. Use PRD §7 wording on the UI. Once a terminal decision is committed it is immutable; serialize state changes so a late callback cannot change the result or add visits after cancellation. Target at final permitted visit takes priority over article-limit failure.

- Unique visits = cardinality of the canonical visited set; validity resolution alone is not a visit.
- Path clicks = successful route article count minus 1; redirects and backtracks add no manual click.
- Current depth = active stack length minus 1 while nonempty; retain final/max depth in the result.
- Backtracks = normal completed/exhausted child-to-parent returns. Failed branch returns are recorded with failure reason and tracked separately; a root pop is not a child-to-parent return.
- Outgoing option count = distinct eligible extracted references, not tree child count. Include pending/skip references with their status; report unknown for uninspected and partial for incomplete extraction.
- Links examined = candidate option records advanced by DFS, counted once per frame cursor; a cached hit or rejected candidate must not masquerade as a visit.
- Network requests = actual provider requests across all operations/retries, not visits; capture cache hits separately.
- If found, preserve source-to-target path in a separate result; otherwise path is absent, not an incomplete chain labelled successful.

Complexity on a fixed finite observed graph: O(V + E) traversal work if identity/link lookups are constant amortized and each eligible option is examined once. V is unique entered nodes; E is observed eligible outgoing options relevant to the run. Explicit stack O(depth), visited/parents O(V); retaining link records, tree and ordered events additionally needs O(V + E) space, plus bounded caches. Real network time and HTML parsing depend on remote response latency, data size and request limits, not just the graph complexity.

## 6. Run data contracts and retention

Conceptual contracts below become shared runtime-validated TypeScript types in implementation, not final application source.

| Record | Required fields |
|---|---|
| ArticleIdentity | pageId, title, canonicalUrl, namespace, requestedReference, optional redirect chain. |
| ArticleNode | nodeId (canonical page ID), article identity, parentId or null, incomingOptionId or null, depth, visitSequence, status, extractionState, outgoingOptionCount (nullable), childCount, source revision/timestamp. |
| LinkOption | optionId, sourceId, orderIndex, originalHref, safeClickUrl, observedLabel/context, targetReference, targetPageId or null, redirect metadata, status and optional failure reason. |
| TraversalEvent | jobId, sequence, observed time, kind, nodeId, related node/option IDs, reason, changed metrics or state delta. |
| SearchJob | opaque jobId, source and target canonical identities when available, requested article budget, operational limits, provider kind, state, timestamps, metric summary, root ID, final result metadata. |
| PathStep | position, from article, incoming observed link label/href/context and safeClickUrl, next article (redirect relationship if present). |
| NavigationPath | source, target, ordered verified PathStep records, pathClickCount, provenance, Found status. |

The root has no incoming link; source equals target produces an empty step list. Link option IDs should be stable within a run (e.g., source node ID plus extraction-order index). Record original href separately from safe normalized URLs; never activate unsafe schemes or hosts. Where an actual visible label cannot be determined, preserve recorded evidence and indicate label unavailable, not a fabricated label.

Retain runs in an in-memory store for the current result session with a configurable expiry for inactive/completed runs (suggested local default 60 minutes after last access), max retained jobs, byte/record ceilings and bounded shared cache. Never evict recorded data from an active run to make progress; stop safely as incomplete before a resource cap would discard evidence. Retain coherent partial records if a cap prevents complete extraction; mark counts partial. Add lightweight paging to tree children, options, path and event history, with stable sort order and cursor. Deleting or expiring a run must clearly return expired/not available; no permanent history requirement. Do not retain full raw article HTML after extracting the necessary evidence unless a bounded, licensed test fixture is deliberately saved.

## 7. Application API and real-time events

All endpoints are same-origin, use JSON unless SSE, and are scoped to an anonymous current browser session/job owner. Opaque random job IDs plus a same-site HttpOnly session identifier provide basic isolation without accounts. Validate requests at runtime. Use clear 4xx errors for invalid requests, missing/expired jobs and active-job conflicts; use a structured error code/message without exposing stack traces.

| Method and route | Purpose |
|---|---|
| POST /api/searches | Accept sourceUrl, targetUrl, maxArticles. Validate shape, enforce one active job, create job and return 202 + job ID/state. Resolve Wikipedia identities asynchronously; report invalid_input if semantic validation fails. |
| GET /api/searches/:id | Authoritative job summary, source/target identities, latest event sequence, current metrics, status, root ID and result availability. |
| GET /api/searches/:id/events | SSE stream with ordered event IDs, batched delivery if necessary and heartbeat. |
| POST /api/searches/:id/cancel | Idempotent cancellation, abort pending requests/waits and finalize partial result. |
| GET /api/searches/:id/tree?parentId=&cursor=&limit= | Root or a bounded ordered page of first-visit child nodes; return child counts and next cursor. |
| GET /api/searches/:id/nodes/:nodeId/options?cursor=&limit= | Inspect the observed outgoing link options in extraction order, statuses and counts; no new provider requests from inspection. |
| GET /api/searches/:id/history?cursor=&limit= | Page all retained ordered traversal/backtrack events. |
| GET /api/searches/:id/path?cursor=&limit= | Read ordered successful path metadata/steps; explicit path-unavailable state if not found. |

The current Express route names use `/api/runs`. The start request accepts both article URLs and the article budget; its provider field defaults to `live` and accepts no other value. Requests that explicitly specify `fixture` are invalid. The server constructs its configured source-aware provider internally and never accepts a client-supplied provider implementation.

For SSE, assign monotonic sequence IDs when events are recorded. A client connects after job creation; on first connection replay retained events after its known sequence (or provide snapshot and subsequent events). On reconnect use Last-Event-ID, deduplicate events, detect gaps, and refresh summary/paginated data if replay is too large or unavailable. Snapshot and subscription must be coordinated so no events are lost between them. Keep full retained traversal history separately from the transport buffer. Never include entire adjacency lists, path or tree in every progress event. Use heartbeat, no-cache, disable response buffering where applicable and respect stream backpressure. Slow/disconnected clients must not block DFS or cause unlimited queued writes. On terminal event, client closes its EventSource; it can still inspect via REST. A disconnect is not a failure or cancel by itself; the run remains bounded by its limits.

Suggested event kinds: validated, node_entered, options_extracted, link_considered, link_skipped, branch_returned, retrieval_failed, provider_wait, progress, run_finished. Carry IDs/deltas and authoritative counters. The browser can animate transitions proportionally, but animation must never determine or modify traversal order, fetch additional articles, or invent events.

## 8. Frontend structure and visualization model

React is a client of the backend, not the crawler. Keep form state, server run state and visual UI state separate. A local reducer/hook can manage search state and event sequence; no global third-party state manager is required initially. Update counters immediately from real events; batch visual graph updates to avoid excessive layouts.

- **Search configuration:** required source and destination input, budget indicator/control, known network constraints, explicit Start. No mode picker, no auto-submitted preset. The form remains input-validated even if frontend code is bypassed, because the backend repeats checks.
- **Live progress:** current article, active path/stack summary (bounded), visits against requested budget, depth, backtracks, elapsed time, latest actual events, waiting/failure explanations and Cancel. Show actual state during connection disruptions; do not animate fabricated visits. Live graph is supporting visual content.
- **DFS Exploration Tree:** canonical root and first-visit child hierarchy remains in backend records after any commenced run. The current UI renders a bounded first window of up to 100 nodes and actual first-visit edges in a full-width React Flow canvas. Graph node selection, focus controls, follow-current and path highlighting remain active. The permanent inspector, article list and history panel are removed; selecting a visible node opens a full-screen inspector that reads the retained node/options records. Avoid full graph layout per event and preserve the backend's bounded pages.
- **Exact Navigation Path:** independent ordered linear view; display source, each actual recorded link instruction and next canonical article until destination. Include link provenance or redirect details and clickable safe URLs. For very long paths, use virtualized/paginated list without losing the full reported route, click count or order. When unavailable, clearly explain the run outcome and keep tree inspection available.
- **Presentation:** desktop, mobile, keyboard, labels/shapes beyond color, reduced-motion support. Graph styling, placement, interaction states, empty/loading/error screens and animation speed will be finalized in DESIGN.md.

The visual tree represents observed exploration, while the path represents the successful subset of parent edges. They are intentionally separate components using the same authoritative run records.

## 9. Proposed repository structure

```text
WikiPath/
├── AGENTS.md
├── README.md
├── package.json
├── package-lock.json
├── .gitignore
├── .env.example
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── DESIGN.md
│   ├── RULES.md
│   ├── TASKS.md
│   └── MEMORY.md
├── frontend/
│   ├── package.json
│   └── src/
│       ├── components/
│       │   ├── search/
│       │   ├── live-progress/
│       │   ├── exploration-tree/
│       │   ├── navigation-path/
│       │   └── common/
│       ├── pages/
│       ├── hooks/
│       ├── services/
│       ├── styles/
│       ├── App.tsx
│       └── main.tsx
├── backend/
│   ├── package.json
│   └── src/
│       ├── algorithms/dfs.ts
│       ├── providers/
│       │   ├── graph-provider.ts
│       │   ├── mediawiki-provider.ts
│       │   └── fixture-provider.ts
│       ├── services/
│       │   ├── article-resolver.ts
│       │   ├── scraper.ts
│       │   ├── request-scheduler.ts
│       │   └── search-manager.ts
│       ├── stores/
│       │   ├── run-store.ts
│       │   └── cache.ts
│       ├── routes/
│       ├── middleware/
│       ├── utils/
│       └── server.ts
├── shared/
│   ├── package.json
│   └── src/
│       ├── types/
│       ├── schemas/
│       └── constants/
└── tests/
    ├── fixtures/
    ├── unit/
    ├── integration/
    └── e2e/
```

This is the proposed eventual repository, not a claim that any source files exist yet. Keep domain DFS independent of HTTP, parsing, storage and React; the search manager owns lifecycle, the provider owns graph retrieval, the store owns recorded run data, and routes expose validated contracts. Allow modest refactoring if architecture boundaries remain intact. Do not create unnecessary empty directories until the corresponding task requires them.

## 10. Reliability, security and operational limits

- Enforce allowlisted endpoint construction and host/scheme validation; discard external redirects, disable unrestricted HTTP redirects, validate resolved click URLs, limit body size and decompressed provider responses, and never accept an arbitrary fetch proxy request.
- Use server-enforced runtime schemas, same-origin request validation for state-changing actions, session ownership checks, opaque IDs, local binding by default, total/session job quotas, bounded request bodies and resource budgets.
- Display/escape article titles and labels as text via React; never inject scraped HTML, scripts, inline event handlers, or unsafe links. External article links open safely with appropriate rel attributes. Do not collect unnecessary personal data or log session secrets.
- Propagate cancellation to all fetches/scheduler waits and periodically yield during cached/fixture traversal so the event loop can service Cancel and SSE. Check cancellation before fetching, before entering each node and before committing new state. Never run an unbounded tight synchronous loop.
- Apply bounded request timeouts, retry classification, backoff and total deadline. Differentiate permanent invalid/missing from temporary network, parse, access and rate-limit failures. Do not declare an unresolved failure a dead end.
- Keep query records, logs and memory bounded. For large or slow runs, return truthful partial results instead of exceeding memory, losing evidence or misrepresenting a completed search.
- Record run/provider source (live, cached, fixture), counts, errors, event sequence and durations; log only necessary diagnostic information. A simulated demo must be conspicuously labelled and use the same traversal engine if it represents algorithm behavior.
- If deploying publicly later, reassess rate/abuse protection, session security, HTTPS, content attribution, runtime support and shared capacity before enabling live searches.

## 11. Verification strategy

| Test group | Required coverage |
|---|---|
| DFS unit tests on fixtures | True order; multiple routes with a longer first path; direct target link later in order; backtracking; cycles/aliases; source equals destination; target on final visit; exhausted vs limit vs incomplete; cancellation. |
| Extraction tests | HTML fixtures with ordered links, duplicate/fragment hrefs, visible label different from article title, content-table links, reference lists, navigation templates, invalid/non-article/red links, redirects, relative URLs and incomplete/malformed extraction. |
| Provider tests | Fixed allowlisted endpoint; normalized identity/namespace; missing source/target; redirect maps; network timeouts/throttling; global scheduler/request caps; cache reuse; partial evidence preservation. |
| API integration | Required inputs on both layers, invalid host rejection, 202 lifecycle, job ownership, single active job, SSE sequence/reconnect and terminal closure, cancellation/idempotence, pagination and valid path provenance. |
| Frontend E2E | Empty configuration, successful/failed controlled searches, accurate live events, final tree including abandoned branches and unvisited option counts, clickable exact linear hierarchy, accessible inspection and cancellation. |
| Large fixture | Iterative traversal through 100,000 nodes, including deep-chain and broad/bounded variants; no recursive call-stack overflow; exact counts; bounded UI and paginated data; cancellation while work is underway. |
| Safe live smoke test | Small compliant test against actual English Wikipedia (including Film → Marvel Comics under a safe budget), with truthful result and actual observed links; no specific route or successful outcome required. Fixture tests provide deterministic acceptance. |

Test all PRD §10 scenarios; do not mark a requirement done from a mocked screenshot or static visualization. Verify exact incoming link evidence and tree children against the recorded event order. Benchmark memory and responsiveness before changing storage or visual rendering limits; document measured results rather than inventing performance scores.

## 12. Approved decisions and change control

The project owner explicitly selected TypeScript for the DFS engine, in-memory initial storage, and React Flow for graph visualization, and requested finalization of the architecture. These choices are binding for P0. The other baseline architecture recommendations are retained as drafted.

| Decision | Approved baseline |
|---|---|
| Stack | React + TypeScript + Vite frontend; Node.js + Express + TypeScript backend; strict iterative DFS in TypeScript; shared contracts in one npm workspace. |
| Link retrieval | Official MediaWiki Action API for canonical identity and parsed article HTML; Cheerio preserves document anchor order. No arbitrary website scraping. |
| Graph visualization | Full-width React Flow with a bounded, ordered DFS tree and separate linear path component. Visible nodes open the full-screen recorded article inspector; backend APIs remain authoritative. |
| Real-time | REST + SSE; single Node service for MVP. |
| Storage | Bounded in-memory jobs/cache/event log for the initial MVP; no database is required to run searches. An owner-approved post-release amendment permits an optional bounded SQLite article/redirect/complete-observation cache. Run history, jobs and events remain in memory. |
| Hosting | Local-first, with a single active live run and conservative operational caps. Evaluate persistent Node hosting and public-use safeguards separately. |

Unresolved details for later documents: visual styling and precise screen layout (DESIGN.md); package versions, exact extraction selectors and appropriate live limits after compatibility/policy validation; coding standards and concrete implementation/testing tasks (RULES.md and TASKS.md). No application implementation has begun.

This document is the approved version 1.0 technical architecture baseline. Changes affecting the PRD or these approved architectural decisions must be agreed explicitly with the owner and reflected in the affected documents. Record architecture decisions and deviations in MEMORY.md. The illustrative operational settings, exact package versions and extraction selectors remain implementation-time validation items, not authorization to exceed Wikimedia policies.

## Owner-approved post-release amendment — Module 2

On 2026-12-21, the owner authorized an optional persistent cache for the existing Live Wikipedia provider. This does not add persistent run history or a required database: if SQLite cannot initialize or write, traversal continues through the existing bounded in-memory caches and protected MediaWiki scheduler.

- Use Node.js `node:sqlite` with `DatabaseSync` (supported by the pinned Node 24 runtime) and keep `~/WikiPathData/database/graph.sqlite` outside the repository by default. `WIKIPATH_ARTICLE_CACHE_DB_PATH`, `WIKIPATH_ARTICLE_CACHE_MAX_BYTES` and `WIKIPATH_ARTICLE_CACHE_TTL_MS` configure path, budget and freshness.
- Store canonical main-namespace article identities, alias-to-page redirect evidence, and only complete ordered link observations. Keep source IDs in every key; the current runtime writes only `live-wikipedia` rows. The isolated Kiwix prototype remains disconnected from this cache and from SearchManager.
- Retain the exact original href, observed label, context, option order, target reference, nullable resolved page ID, redirect chain, nullable revision ID and retrieval timestamp. A SQLite hit is surfaced as `cached` with the original retrieval timestamp, never as a new live response.
- Start with a 1 GiB database budget and a 24-hour cache TTL. Stop cache writes at the configured budget or when a write would leave less than 25 GiB free; do not evict or compact automatically. Identity/source/schema changes invalidate affected cache records, and extraction schema changes invalidate observations while preserving canonical identities.
- Exclude database files and SQLite sidecars from Git. Manual cleanup is to stop the backend and remove only `graph.sqlite` plus its SQLite sidecars; never remove the separate Kiwix archive as part of cache cleanup.

This amendment does not alter DFS, API pacing/caps, cancellation, SSE, run storage or the frontend. The selected built-in SQLite API is marked Active Development in Node 24; its stability status is recorded as a maintenance limitation.

## Owner-approved post-release amendment — Module 3

On 2026-12-21, the owner authorized production integration of the existing Kiwix prototype and downloaded ZIM on `performance-optimization`. This amendment adds local Kiwix ahead of Live Wikipedia while leaving the strict DFS implementation, API contract, frontend layout, cancellation, SSE, traversal limits and run storage unchanged.

- Runtime retrieval checks bounded in-memory identity/observation caches and the corresponding source-scoped SQLite namespace before requesting data. Kiwix identity resolution uses loopback HEAD requests and observed redirects; full HTML extraction and the existing ordered extractor run when DFS expands a visited Kiwix article. A missing article, unavailable local service, corrupt response or failed/partial extraction falls back to the existing MediaWikiProvider only when Live access is enabled. All Live operations still use the fixed Action API endpoint and the existing serial scheduler, contact-identifying User-Agent, request cap, response cap, timeout, retry/backoff and cancellation.
- Keep Kiwix and Live observations separate. Kiwix rows use source `kiwix:<bookName>` and the configured ZIM SHA-256 as the source version; a changed snapshot invalidates only that Kiwix namespace. Live rows remain in `live-wikipedia`. Do not combine the ordered option arrays or claim revision parity. A traversal may contain both sources, and article identity, observation source and snapshot provenance are available to the existing UI and exact path evidence.
- Preserve original Kiwix hrefs, local safe-click URLs, observed labels, context and DOM order. Map local Kiwix target references to canonical English Wikipedia article URLs for identity resolution without changing their observed hrefs. Cache only complete observations. Memory caches are bounded to 1,024 identities/2 MB and 32 observations/8 MB; persistent SQLite retains its configured 1 GiB default, TTL and 25 GiB free-space floor.
- Configure Kiwix explicitly with `WIKIPATH_KIWIX_ENABLED=true`, a loopback `WIKIPATH_KIWIX_BASE_URL`, `WIKIPATH_KIWIX_BOOK_NAME` and `WIKIPATH_KIWIX_ZIM_PATH`. The backend hashes the configured external ZIM for snapshot provenance. The service must be started against that same file and remain loopback-only. Keep all ZIM and database files outside Git and preserve the existing local `.env` unless the owner changes it.
- The installed computer-focused ZIM is a subset, not all of English Wikipedia. Local link lists can differ from current Live output and can route DFS differently. When Live is disabled, a missing local article is a temporary retrieval failure, never proof of global unreachability. At Module 3.1 closeout Guided DFS was not yet authorized; the owner-approved Guided DFS design is in §14.

Module 3 benchmark and test results are recorded in [PERFORMANCE.md](PERFORMANCE.md) and [TASKS.md](TASKS.md). The selected Node 24 SQLite API remains a documented maintenance limitation.

## Owner-approved post-release amendment — Module 3.1

The owner authorized a focused Kiwix retrieval-pipeline optimization on `performance-optimization` before Guided DFS. Module 3 is committed as `14c6765`; Module 3.1 was later pushed as `fb80b0c` at the owner's request. Do not merge to `main` or download another dataset. Preserve source/snapshot separation and the sequence memory → source-aware SQLite → local Kiwix → protected Live fallback.

- A pre-change audit found speculative work in the existing DFS: when it reaches an unresolved option, `preResolveOptions` requests identities for up to the next 50 unresolved references before the traversal consumes those references. For Kiwix, every uncached reference is a loopback HEAD request (plus any observed redirect hops). The prior Ada Lovelace → Computer run used 1,084 Kiwix HTTP requests for 37 visited articles, 48 examined options and 3,407 extracted options. The batch changes only when identity metadata is requested, but it transfers and validates identities for many options DFS never examines.
- `KiwixGraphProvider.resolveArticles` queues batch entries before resolving them and does not coalesce identical normalized keys within that pending batch or share an in-flight local lookup. Positive identities are cached by normalized URL/title/redirect aliases and in source-versioned SQLite. A Kiwix 404 has no negative-cache record, so missing titles can be looked up again in later searches; transient failures must not be negatively cached.
- Keep eager batch resolution for the direct Live Wikipedia provider, where it reduces protected API traffic. The hybrid provider is lazy for every current frame, including frames whose article identity or observation came from Live: a hybrid batch still probes Kiwix for every title before the cursor consumes it. The DFS cursor, option order and branch entry decisions are unchanged.
- Coalesce same-normalized-key local identity lookups within a resolution batch and across concurrent callers. Count actual local HTTP requests from each Kiwix operation, including the request count attached to a confirmed error, so concurrent callers do not double-count a shared request. Group duplicate Live fallback references before calling the existing protected provider.
- Use a bounded 2,048-entry in-memory negative identity cache plus a source-scoped SQLite `missing_references` table with a 15-minute TTL. Persist only a confirmed local Kiwix `missing_article`/404. Never cache timeout, cancellation, unavailable service, corrupt data, invalid response or extraction errors as a miss. A successful identity write clears the negative alias; a changed source/snapshot version invalidates negative entries with its Kiwix namespace.
- Keep positive identity keys normalized over requested/canonical title and recorded redirect aliases. Redirect resolution remains required to establish canonical identity and is counted as real local HTTP traffic; no redirect hop is suppressed.
- Node's built-in `fetch` is already the local HTTP client. Do not add a custom pool/dependency unless controlled measurement shows connection reuse is missing. Do not reorder options, resolve an unexamined Kiwix candidate, or mark unresolved references as visited.

The matched loopback ZIM benchmarks and bounded hybrid runs used identical pair/budget/cache settings, with new temporary SQLite files under the operating system temp directory. Results, exact paths, memory observations, API caps and limitations are recorded in PERFORMANCE.md. No new ZIM was downloaded; the 25 GiB minimum free-storage rule and all Live request protections remain in force.

## 13. Technical references

These are the reference documents consulted for the architecture; verify version-specific compatibility and current policy again at implementation.

- MediaWiki Action API, query and redirects: https://www.mediawiki.org/wiki/API:Query
- MediaWiki Action API, parsed article content: https://www.mediawiki.org/wiki/API:Parsing_wikitext
- MediaWiki API etiquette: https://www.mediawiki.org/wiki/API:Etiquette
- Wikimedia Foundation API Usage Guidelines: https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_API_Usage_Guidelines
- Cheerio HTML parsing: https://cheerio.js.org/docs/intro/
- SSE and EventSource: https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events
- React Flow graph component: https://reactflow.dev/api-reference/react-flow
- Vite project setup: https://vite.dev/guide/
- Node.js global APIs: https://nodejs.org/api/globals.html

## 14. Guided DFS runtime contract

Guided DFS is the only traversal algorithm. `SearchInput` and `SearchJob` contain no traversal-mode field. The strict object request schema rejects any extra `traversalMode` field, including the obsolete value `"strict"`; it never silently substitutes the current algorithm. The existing iterative DFS frames, canonical visited-page set, parent/incoming-option evidence, run budget and lifecycle controls are unchanged. For each expanded article, the engine scores the stored options and keeps a separate candidate index order sorted by descending deterministic relevance score, then ascending original `orderIndex`. It does not mutate the provider's link array or reorder the original option records.

The lightweight score uses already observed metadata:

1. Verified canonical page ID equal to the resolved destination: **1000**.
2. Exact normalized candidate title or observed link label equal to destination title: **950**, pending the normal canonical identity check before that candidate can count as the destination.
3. Otherwise: `round(6 × T + 2.5 × K + L + 0.5 × C)`, where each component is in `[0, 100]`: `T` is normalized title bigram Dice similarity; `K` is destination-token overlap in candidate title, label and local context; `L` is label bigram Dice similarity; `C` is token overlap in local context. Ties preserve first original hyperlink order.

The result retains every extracted option with its original position and carries score components, canonical-match/exact-title evidence and guided rank. Considered events expose original order and guided order separately. Relevance data is evidence for prioritization only; unresolved titles are still subject to existing lazy resolution, failure, timeout, cancellation and API limits. No score establishes an edge or route. No external AI service or model is used. Token overlap and character bigrams are weak proxies for semantic relevance, are language-specific, can be misled by ambiguous titles and may rank a dead end first. Scores are not probabilities and are not calibrated relevance values across unrelated searches.

Guided scoring does not change source/snapshot isolation. The score inputs and every chosen path edge refer to the exact source observation already selected by the existing memory → SQLite → Kiwix → protected Live pipeline. Cache hits cannot combine Kiwix and Live link lists. Path reconstruction still validates the canonical target against the observed candidate identity and uses the original hyperlink evidence.

## 19. Owner-approved UI Module 4 — Guided DFS exclusivity and tree states

The frontend has no traversal-mode selector and sends only source URL, destination URL, article budget and the existing compatibility provider value. Job responses no longer expose traversal mode. All option records may carry relevance evidence, and the full-screen inspector displays score/rank/reasons only where the backend recorded them.

The React Flow exploration tree keeps its established oval-node, dashed smooth Bézier, top-down layout and 100-node window. Real `node_entered` events drive forward edge/node cues, and real `branch_returned` events drive the labelled parent-return cue. Reduced-motion styles remove motion without changing event order or delaying backend search. Destination-found and successful-path styling is distinct from explored non-path branches.

Tree path node/edge styling is derived from actual paged `NavigationPath` step records: source ID, next ID and observed `optionId`. The frontend reads at most the first 99 stored path steps for the first 100-node canvas; every route step deeper than that cannot belong to a first-100 visit and remains in the paged exact path view. If recorded path articles are outside the visible canvas window, show the hidden count and state that only visible, recorded route items are highlighted. No edge is inferred from a path-node ancestor chain.

## 15. Owner-approved Module 5 operational validation

The final integration review retained the existing memory → source/snapshot-scoped SQLite → optional local Kiwix → protected Live fallback. No provider hierarchy, DFS contract, frontend layout or request protection was changed. Both public start commands are `npm run dev` for Vite plus Express and `npm run build && npm start` for the same-origin production build; the verified default bind is loopback. Kiwix remains optional and uses the existing external ZIM only.

- Kiwix unavailable, absent ZIM pages, local extraction failures, cache initialization/read/write failures and Live request failures are treated as retrieval failures or incomplete results; they do not establish that a destination is unreachable. Confirmed missing Kiwix identities can be negatively cached within the existing TTL. Cancellation and one-active-live-run protections remain in force.
- Live request limits remain 100 requests per run, one in flight, at least 1,000 ms between requests, 15 seconds per request, 180 seconds per run and 5 MB per response. A final real-world benchmark applied a more conservative eight-request cap to each run. Request caps are safeguards rather than recommended crawl quotas.
- SQLite stays outside Git, defaults to a 1 GiB cap and 24-hour TTL, and stops writes at its cap or before consuming the 25 GiB free-space reserve. A corrupt/unavailable cache disables persistence while bounded memory caching remains available. No automatic database cleanup or compaction was added.
- Dataset and runtime validation do not authorize public deployment. The app has been smoke-tested as a built local loopback app; remote hosting would require a separately approved architecture for authentication, abuse controls, monitoring and applicable data-access/licensing review.
- The Vite build still emits its existing two dependency annotation notices and a 536.49 kB minified JavaScript chunk warning (167.37 kB gzip). No manual chunk split was applied because it would not reduce total shipped JavaScript and no measured benefit was established.

The exact pair outcomes, source coverage and observed path evidence are in [PERFORMANCE.md](PERFORMANCE.md); full reliability and final verification evidence is in [TASKS.md](TASKS.md) and [MEMORY.md](MEMORY.md). Final Git integration into `main` was subsequently authorized and completed. Public deployment remains separately approval-gated.

## 16. Owner-approved post-release Module 1 — interface restructuring

At the UI Module 1 checkpoint on 2026-12-22, the owner authorized a front-end-only layout change. React Flow occupied the full result width with a taller responsive viewport; exact path, statistics, selection state, source provenance, viewport controls and traversal-driven animation remained. The visible inspector, article list and activity/history panel were removed. The inspector rendering and option-loading logic remained hidden for later reuse. No DFS, provider, cache, shared schema or backend API changes were made. UI Module 3 later implemented the full-screen inspector using the backend tree, options and ordered-history endpoints; UI Module 4 later removed Strict DFS and added evidence-based path highlighting.

## 17. Owner-approved post-release UI Module 2 — tree and theme

The owner approved a front-end-only follow-up on `ui-ux-improvements`. It retains the Module 1 React Flow canvas and the 100-node display window. Article records remain ordered by backend first visit; the existing iterative bounded layout renders only the first window and preserves parent/child depth hierarchy. Node presentation uses the finalized oval shape and status-specific source, destination, current, visited, failed, and backtracked cues. Edges use React Flow's smooth default Bézier path with a dashed stroke. Actual entry and recorded return events continue to drive visit and backtracking cues; no algorithm events are synthesized.

The frontend owns a two-value theme state (dark/light), initializes to dark unless `localStorage['wikipath-theme']` stores `light`, and saves explicit changes. It intentionally does not follow OS appearance changes. Semantic CSS variables cover page/surface/text/status/control colors; React Flow canvas, nodes, edges, minimap, controls, attribution, and background dots respond to the same theme. Theme changes do not alter run, selection, path, or statistics state. This adds no API, shared contract, provider, cache, database, or DFS changes.

## 18. Owner-approved post-release UI Module 3 — full-screen article inspector

On `ui-ux-improvements`, selecting a visible article node by mouse or native keyboard activation opens a full-viewport inspector in a portal. The underlying React Flow canvas and active run remain mounted. The main application surface is inert while the dialog is open; Escape and an explicit close button dismiss it. Opening captures and freezes the current viewport, zoom and initiating button; closing restores that viewport and returns keyboard focus to the same node. Manual article selection disables follow-current, while the inspector does not start, pause, cancel or restart traversal.

Article details use the already loaded tree record: canonical identity and URL, depth/status, parent, extraction state, observed hyperlink count, visited-child count, article/observation source and snapshot. Parent/child relations come from recorded `parentId` values and visible tree nodes; missing nodes beyond the 100-node window are identified as outside that loaded window. No relationship labels or counts are synthesized. The existing `GET /runs/:jobId/nodes/:nodeId/options` endpoint supplies ordered recorded options. Its cursor pages are read only on selection, search/filter or pagination. Search/filter may request all stored option pages for that node; there is no direct Wikipedia request. Status pills distinguish the recorded terminal option status and whether an option resulted in a child visit/already-visited observation. Guided rank and reasons render only where the run record contains relevance evidence.

The dialog uses a labelled modal role, initial focus, a Tab/Shift+Tab focus trap, Escape handling, scroll containment and responsive layouts in both existing themes. Live tree refreshes update the article record without closing the dialog or clearing link query/filter/page state. Option refreshes read only stored run evidence and do not change backend traversal. The previous permanent inspector is not restored. No backend, DFS, provider, cache, database, shared type, API contract, 100-node cap or graph design changed.

## 20. Owner-approved UI Module 5 — progressive tree and bounded rendering

The previous first-100-node window is removed. The frontend reads `/tree` through the existing cursor-paged API in pages of 200. It appends unique nodes in backend first-visit order and retains the cursor until the complete recorded tree has been loaded. A loaded/total count, remaining-record notice and explicit page control disclose partial canvas data. Article search is scoped to loaded records. Destination navigation walks recorded pages until the recorded target node is loaded; it never invents an edge or path. The separate exact-path API remains paged, and tree-path highlighting uses only the exact recorded source, next-node and option-ID tuple when all required nodes are loaded.

`appendTreeLayout` assigns each new node a position once using its depth and next stable lane. It does not reposition earlier nodes when new pages arrive. `ReactFlow` receives the loaded tree data and enables `onlyRenderVisibleElements`; production browser fixtures observed eight mounted graph nodes for 500, 1,000 and 5,000 loaded articles at the sampled viewport. Node positions and edge parent IDs remain derived from recorded first visits, so loaded branches retain connected parent-child edges. The map is not a complete spatial layout optimization for arbitrarily wide trees: each same-depth article takes a new horizontal lane, and lane spacing/very wide views remain a usability limitation.

The article inspector scans the existing same-origin stored-options pages with abortable requests. Searches and manual browsing retain at most one 50-option API/search batch at once and discard replaced source pages; the five-row inspector pager remains. Extraction order and the option's stored relevance evidence are preserved. No Wikipedia provider call is made by search or inspection.

The run store previously measured serialized size by copying and serializing the entire growing run event array on every event. `appendEvent` now calculates the exact size delta for the appended event, updated job/version and partial-node replacements/inserts. Capacity and finalization reserve checks remain the same; the later full serialization used to commit a final result remains. A 1,000-event regression test recomputes the full serialized record and matches the maintained byte count.

The production Vite build separates React Flow and scheduler modules with Rollup manual chunks. This keeps each minified JavaScript chunk below 500 kB without changing the warning threshold. All chunks are still required at initial load; this is a cache/composition improvement, not a reduction in total JavaScript transfer. Measured bundle and fixture results are recorded in [PERFORMANCE.md](PERFORMANCE.md).
