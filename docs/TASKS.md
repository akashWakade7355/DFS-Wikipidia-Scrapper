# WikiPath — Development Roadmap and Task Tracker

| Field | Value |
|---|---|
| Document | TASKS.md |
| Version | 2.1 |
| Status | M7, performance Modules 1–5 and post-release UI Modules 1–4 verified |
| Scope | P0 English Wikipedia source-to-destination Guided DFS |
| Baselines | PRD.md v1.9; ARCHITECTURE.md v1.9; DESIGN.md v1.7; RULES.md v1.6 |
| Approach | Algorithm-first, fixture-first, incremental vertical integration |
| Current implementation progress | 30/30 core tasks, performance Modules 1–5 and post-release UI Modules 1–4 complete |
| Current milestone | UI Module 4 complete; stop for owner review before UI Module 5 |
| Start authorization | GRANTED — T01–T30, performance Modules 1–5, final main integration and UI Modules 1–4; no UI Module 5 or public deployment authorization |

## 1. Purpose and execution policy

This file converts the approved product, architecture, design and development rules into implementation milestones. It is a checklist for the AI coding agent and the project owner, not evidence that the application already exists. Current progress is recorded in the task boxes and summary below.

Do not begin scaffolding, installing dependencies, coding, running live Wikipedia requests or deploying until the owner has approved the planning documents and explicitly authorized development. Finalizing this roadmap alone does not authorize coding.

The approved algorithm-first sequence is to prove the algorithm in isolation on deterministic fixtures before implementing the live Wikipedia provider, then integrate the backend and frontend. This keeps failures attributable to a particular layer. P0 includes both final visual results and real event-driven live progress; do not postpone either to an optional phase.

### Task status and verification

- Pending: an unchecked task box means unstarted or not yet verified.
- In progress: note the active task ID in MEMORY.md and the task tracker; keep its checkbox unchecked until verified.
- Blocked: note the exact issue, prerequisite or decision in MEMORY.md; keep it unchecked.
- Done: check a task box only after its acceptance criteria and required checks have actually passed.

Use one task (or a coherent milestone when appropriate) at a time. Routine choices within approved scope do not need separate approvals. Ask before material scope, architecture, security policy, design or deployment changes. Continuous testing is mandatory; every task has applicable checks and tests, not merely the final phase. Review after every milestone: demonstrate completed work when applicable, summarize acceptance checks and actual test results, disclose blockers or deviations, and identify the next milestone. Present that checkpoint to the owner before proceeding to the next milestone. If a milestone gate fails or the owner requests changes, resolve the issue before continuing. Routine tasks within the approved milestone do not require separate approval. Store real commands/results in MEMORY.md; never premark work done. Verify dependencies before starting a task; explicit prerequisite references below supplement the prior milestone gate.

### General definition of done

For every implementation task: meet its acceptance criteria, preserve approved scope, add or update applicable tests, run lint/typecheck/test/build checks as appropriate, inspect the result and diff, document meaningful decisions/outcomes in MEMORY.md, then mark the task done. No required failed/unrun test or known blocking issue can be silently waived. A milestone gate must pass before proceeding. For tooling commands that do not yet exist, record that fact explicitly; create the required scripts during M1.

## 2. Milestone map

| Milestone | Tasks | Goal | Exit gate |
|---|---|---|---|
| M0 — Planning readiness | P01–P03 (planning, not counted) | Complete and approve documentation; receive explicit start authorization | G0 |
| M1 — Foundation | T01–T03 | Reproducible TypeScript workspace and shared contracts | G1 |
| M2 — DFS engine | T04–T08 | Correct deterministic traversal, path and event records | G2 |
| M3 — Wikipedia provider | T09–T13 | Safe, ordered, evidence-preserving article retrieval | G3 |
| M4 — Backend and realtime | T14–T18 | Bounded jobs, REST, SSE and cancellation | G4 |
| M5 — Frontend vertical slice | T19–T22 | Real fixture-driven end-to-end search workspace and both results | G5 |
| M6 — Visual experience | T23–T26 | Polished, adaptive, animated, accessible exploration and path | G6 |
| M7 — Verification and local release | T27–T30 | Full acceptance, stress tests, compliant live smoke and local handoff | G7 |

Implementation task count: 30. Planning tasks are separate. Milestones are arranged in prerequisite order, not calendar commitments. Specific effort and completion dates will be estimated after repository/toolchain inspection, not invented here.

## 3. M0 — Planning readiness

**Dependencies:** none. No application implementation or live crawl.

- [x] **P01 — Finalize remaining planning documents.** Approved planning files verified in the implementation workspace on 2026-12-19; MEMORY.md initialized with the verified handoff and authorization record.
- [x] **P02 — Confirm implementation handoff.** Confirmed the current repository root and all seven planning files on 2026-12-19. Scope remains local-first with no public crawler release.
- [x] **P03 — Obtain explicit authorization to start.** Owner explicitly authorized Module 1 tasks T01–T08 on 2026-12-19.

**G0 — Ready to implement:** all seven planning documents finalized, no unresolved blocking conflicts, ownership/workspace known, express start authorization recorded. Current G0 status: passed on 2026-12-19; the owner authorized T01–T08 and later extended authorization through T18.

## 4. M1 — Foundation and shared definitions

**Depends on:** G0.

- [x] **T01 — Initialize the workspace and toolchain.**
  - Work: inspect existing files (preserve owner edits); set up npm workspaces for frontend, backend, shared; choose compatible supported Node/TypeScript/React/Vite/Express releases and pin dependencies; gitignore, sample environment and README setup notes. Use approved folder boundaries, create directories when needed.
  - Acceptance: reproducible install with lockfile, local development scripts and a minimal reachable frontend/backend scaffold. No public deployment or premature live calls.
  - Verify: installation, smoke start/build, dependency compatibility and safe local configuration. Record exact versions and commands in MEMORY.

- [x] **T02 — Establish strict code quality and test infrastructure.**
  - Depends on T01. Configure strict TypeScript, ESLint, Prettier and npm quality/build scripts. Set up Vitest, Supertest and Playwright test structure, with fixture folder and dependency-free network tests where possible.
  - Acceptance: lint, formatting check, typecheck, unit test and build commands execute successfully on the scaffold; test failures correctly fail the command; browser smoke harness is runnable.
  - Verify: execute available quality gates and a minimal actual test. Don't claim application correctness from a scaffold test.

- [x] **T03 — Define shared domain contracts and settings.**
  - Depends on T02. Define runtime-validated inputs, identities, link options, nodes, events, jobs, states, metrics, paths, paged payloads and errors per architecture. Include the 1–100,000 unique-article budget (default 1,000) and separate configurable operational limits without claiming validated live settings.
  - Acceptance: strict shared types and runtime parsing used across package boundaries; invalid fields/bounds rejected; explicit terminal state and nullable/partial count semantics.
  - Verify: schema boundary, required source/target, numeric range and event contract tests; lint/typecheck/build.

**G1:** codebase starts locally, shared contracts are verified and quality scripts run. Owner receives reproducible setup commands. **Passed 2026-12-19**; see T01–T03 evidence in MEMORY.md.

## 5. M2 — Algorithm correctness before networking

**Depends on:** G1. Use deterministic graph fixtures; no Wikipedia network access.

- [x] **T04 — Define GraphProvider and FixtureProvider.**
  - Work: implement the approved provider abstraction, ordered fixture options, canonical ID/alias resolution, provenance, fixture errors, mock delays and cancellation. Create small synthetic graphs with differing link labels and directed edges.
  - Acceptance: provider is independent of React/Express; deterministic fixtures support the same contract as future live retrieval; test fixtures explicitly labelled.
  - Verify: fixture identity, ordered options, duplicate/alias and classified failure tests.

- [x] **T05 — Implement strict iterative DFS.**
  - Depends on T04. Implement stack frames, canonical visited set, ordered option cursor, parent/incoming link records and backtrack semantics in backend/src/algorithms/dfs.ts. Do not use recursive calls or target heuristics. Check target at entry and enforce visit budget.
  - Acceptance: correct first-discovered traversal even when a shorter alternative exists; no duplicate canonical visits; direct link later in order is not jumped to; target at last allowed visit succeeds.
  - Verify: deterministic tests for linear/direct paths, strict sibling order, multiple routes, later direct target, cycles/duplicates, start equals target, and final budget target.

- [x] **T06 — Implement honest terminal states and lifecycle hooks.**
  - Depends on T05. Classify empty stack, article cap, unresolved provider failure, invalid input, cancellation and resource limits. Preserve coherent partial evidence. Yield periodically and propagate AbortSignal; never treat failed retrieval as an exhausted dead end.
  - Acceptance: found/limit/exhausted/incomplete/cancelled/invalid_input semantics match PRD; no work after cancellation takes effect; cancellation during provider wait is supported; no unbounded synchronous loop.
  - Verify: finite disconnected fixture, failures, time/resource cap simulation, cancellation before/during entry, no late terminal mutation.

- [x] **T07 — Record exploration and reconstruct exact path.**
  - Depends on T06. Record first-visit parents/children, ordered observed option statuses, unknown/partial counts, monotonic traversal events, normal and failure returns, visit sequence and separate metrics. Reconstruct and verify the incoming-option chain.
  - Acceptance: actual tree includes abandoned branches; skipped/duplicate/pending references are not tree children; links examined/visited/backtracks/network requests/path clicks distinct. Only Found returns successful hierarchy; zero-click path valid. Preserve genuine label, href, context/redirect information when present.
  - Verify: backtracking fixture, five options/two children fixture, unknown/partial options, differing anchor label/target and redirect, path edge verification.

- [x] **T08 — Complete deterministic DFS acceptance suite.**
  - Depends on T05–T07. Assemble and run all algorithm-level scenarios from PRD §10; include a deep-chain preflight (additional 100,000-node tests in M7). Inspect actual event order and path evidence from a small branch/backtrack fixture.
  - Acceptance: fixture tests establish algorithm order and terminal truth; no hidden BFS, shortcut, repeat visit or fabricated edge. Provider remains replaceable.
  - Verify: full M2 tests, lint/typecheck/build; demonstrate fixture output to owner and record commands, counts and limitations.

**G2:** independently verified algorithm and evidence model. A deterministic backtracking example can be explained step-by-step. No assertion of a live route yet. **Passed 2026-12-19.**

## 6. M3 — Safe Wikipedia provider and ordered extraction

**Depends on:** G2. Network behavior tested with mocked responses first.

- [x] **T09 — Validate inputs and resolve canonical articles.**
  - Work: frontend-shared shape rules plus independently enforced server checks for HTTPS exact en.wikipedia.org /wiki/ paths, approved port, credentials, encoding, query/fragment policy; construct only allowlisted Action API requests. Resolve normalized titles, redirects, main-namespace page IDs, missing pages and temporary failures.
  - Acceptance: source and destination both required; canonical aliases counted once; valid colon-containing article titles not blindly rejected; unsafe URL/redirect rejected; outage is not invalid article.
  - Verify: mocked API normalization/redirect, missing input, invalid hosts/schemes/ports/routes, fragments and transient failures.

- [x] **T10 — Implement article-content link extraction.**
  - Depends on T09. Parse approved action=parse HTML using Cheerio; scan eligible anchors in DOM order, filter non-content and non-article references, resolve safe relative hrefs, deduplicate normalized options preserving first occurrence; capture real text, href, accessible label/context where available, revision/timestamp and extraction completeness.
  - Acceptance: content tables included when eligible; citation/reference lists, navigation templates, site chrome, red links, external links, non-article and same-article links excluded. Pending resolution recorded honestly; missing actual link label not fabricated.
  - Verify: representative saved/synthetic HTML fixtures, duplicates, relative URLs, fragment variants, extraction order, malformed or partial input and original link evidence.

- [x] **T11 — Implement global request scheduler and cache.**
  - Depends on T09. Enforce serial scheduling (one live run, one in-flight live request), descriptive User-Agent/contact configuration, bounded caching, per-request timeout, total request/time/response limits, bounded backoff/retry and cancellation. Count all actual requests and retries. Run-scoped snapshots preserve evidence; cache metadata retained.
  - Acceptance: all provider operations use one limiter; no uncontrolled redirects or unbounded waits; cooling-off/throttle instructions honored; cache/limits do not discard active-run evidence.
  - Verify: mocked clock/requests for retry counts, cache age and hits, throttle/Retry-After/maxlag handling, abort while waiting/fetching, response size limits and safe endpoint construction.

- [x] **T12 — Integrate MediaWikiProvider.**
  - Depends on T10 and T11. Compose canonical resolution, rendered article retrieval, parsing/snapshot and ordered options. Classify missing/ineligible versus incomplete data. Switch fixture and live provider through the same GraphProvider; no fallback fixture data disguised as live.
  - Acceptance: provider can drive existing DFS unchanged against realistic mocked data; inspector data requires no new crawling; failed retrieval cannot masquerade as dead end.
  - Verify: integration using mock API with ordered links, redirects, caching, failures and path provenance. Re-run DFS suite using contract-compatible provider tests.

- [x] **T13 — Validate live-operation configuration before real requests.**
  - Depends on T11–T12. Review current Wikimedia API usage/access, robots restrictions, terms and attribution; verify operator contact and safe config. Record effective conservative limits, cache/freshness settings and policy date/source in MEMORY. Architecture examples (100 requests, 15s timeout, 1s pacing, 3min run cap) are provisional, not permission. Lower limits as appropriate; obtain approval for material deviations.
  - Acceptance: validated policy-compliant live controls and explicit settings ready for small smoke test; no large crawl. If compliance or operator contact cannot be established, live use remains blocked rather than disabling guardrails.
  - Verify: config and request-budget tests, reviewed sources and operator-approved operational changes. Any real preliminary sample must be explicitly within the approved safe budget and recorded.

**G3:** WikiPath can retrieve and parse live-compatible source data with verified network safeguards. **Passed 2026-12-19 using mocked responses only; live access was disabled then because the project contact had not yet been supplied.** The owner later supplied the contact during M6; see the recorded M6 one-article live smoke. This does not replace the M7 acceptance matrix.

## 7. M4 — Backend, jobs and real-time progress

**Depends on:** G3 (including validated controls before enabling live mode).

- [x] **T14 — Implement in-memory run store and retention.**
  - Work: store bounded job records, nodes, ordered options, events, path and caches; enforce expiry, job/record/byte caps, stable paged reads and explicit expiration/errors. Stop incomplete rather than silently evict active evidence.
  - Acceptance: full recorded tree/options/history/path inspectable within bounded storage; overflow retains coherent partial record; no mandatory database.
  - Verify: memory-cap, expiry, pagination/cursor, ownership contract and partial retention tests.

- [x] **T15 — Implement search manager and lifecycle.**
  - Depends on T14. Connect validation, chosen provider, iterative DFS, store, real metrics and event publication. Enforce one active live job, serialized state, terminal immutability, cancel/AbortController and deadlines.
  - Acceptance: duplicate starts prevented; cancellation idempotent; no late callbacks mutate terminal results; same-article zero clicks and final-budget success maintained.
  - Verify: job manager fixture/mocked provider tests for validation, concurrency, error/cancel races, time/resource caps, exhaustion and recovery.

- [x] **T16 — Implement validated REST API.**
  - Depends on T15. Implement documented start, job summary, cancel, tree children, node options, history and path endpoints. Validate request/response shapes, opaque IDs, session ownership, same-origin mutation protections, bounded body/page sizes; local binding by default.
  - Acceptance: expected route and status semantics; expired and path-unavailable explicit; paged inspection reads stored records only; no unauthorized access or arbitrary fetch proxy.
  - Verify: Supertest API lifecycle, invalid requests/IDs, unauthorized access, duplicate jobs, cancellation, all pages and expired job tests.

- [x] **T17 — Implement reliable SSE stream.**
  - Depends on T15–T16. Monotonic IDs, coordinated initial snapshot/replay, Last-Event-ID, deduplication/gap recovery contract, heartbeat, terminal closure, slow-client handling, bounded buffering and cleanup.
  - Acceptance: event stream shows actual ordered progress; reconnect can synchronize authoritative state without duplications/loss; no full adjacency list in each event; disconnect does not itself imply cancellation; no unbounded buffering.
  - Verify: integration tests for sequence, reconnect/replay/gap, late subscription, slow/disconnected client and terminal close.

- [x] **T18 — Verify backend end-to-end with fixtures.**
  - Depends on T14–T17. Run a fixture-backed job through actual REST/SSE, observe its first visits and backtracks, inspect each option/history page and retrieve exact path; cover cancelled, incomplete and limit scenarios.
  - Acceptance: backend exposes the exact recorded graph/path and authoritative counters independent of frontend; security, cancellation and resource guards pass; no invented network traffic or events.
  - Verify: complete unit/integration suite plus lint/typecheck/build; record example outputs and evidence.

**G4 — PASSED 2026-12-19.** Backend API is testable locally and truthfully streams actual DFS events from fixture runs. Full format, lint, typecheck, unit/integration tests and build passed; no live requests were made. Stop here until the owner authorizes M5.

## 8. M5 — Frontend vertical slice

**Depends on:** G4. Build working interface with actual fixture-backed backend before visual polish; distinguish fixture/test mode visibly. The final app must support real approved live data.

- [x] **T19 — Build search form and configuration.**
  - Work: separate initially empty source and destination URL inputs, example hints (not automatic defaults), visit-budget control, operational limit disclosure, validation, Start/Cancel/Search Again controls and server validation messages.
  - Acceptance: cannot start missing or unsupported inputs; no source-only mode, automatic submission or duplicate job. Cold load empty; explicit Search Again retains editable values as DESIGN permits.
  - Verify: Playwright checks cold-load empty fields, required/valid URLs, unsupported host, budget bounds, disabled start and editable retained values after Search Again. Duplicate starts are prevented by pending-state control.

- [x] **T20 — Connect client state and live progress.**
  - Depends on T19. REST services, SSE connection/replay, authoritative reducer, job lifecycle, real counters/current node/depth/backtracks/elapsed time, data-source/wait/failure state, cancellation and reconnect/expiry UX.
  - Acceptance: actual counts reflect backend; connection interruption marked stale until synchronized; no fake progress; terminal status immutable; cancel stops backend and preserves partial data.
  - Verify: actual REST/SSE fixture run, authoritative metrics/events, EventSource replay and sequence catch-up through a bounded history window. Existing backend tests cover cancellation and terminal commits; browser checks cover terminal status and new-search flow.

- [x] **T21 — Build bounded DFS Exploration Tree.**
  - Depends on T20. React Flow with canonical root, first-visit child edges and deterministic top-down/sibling order; initial bounded render window, expansion/collapse/paging, node inspector for observed options, child counts, statuses, all recorded history and backtrack chronology. Include accessible tree/list alternative.
  - Acceptance: recorded first-visit branches and every stored option inspectable via bounded navigation; observed counts not confused with child count; pending/skipped/failed distinct; no extra crawl from inspecting; highlight verified found path without hiding other branches.
  - Verify: browser integration inspects recorded fixture branches/options and exact ordered labels; canvas is capped at 100 rendered nodes and the accessible list, inspector, option pages and event pages load bounded evidence. Existing DFS/backend tests cover cycle references, extraction counts, partial/unknown counts and backtrack evidence.

- [x] **T22 — Build independent Exact Navigation Path and results summary.**
  - Depends on T20–T21. Render full-width vertical source/step/next destination hierarchy below tree; actual recorded link labels, safe click URLs, next article/redirect context and page/paginated access for long routes. Distinguish click count versus visits. Keep partial tree with unavailable-path explanation for other outcomes.
  - Acceptance: found route contains only verified click chain, zero-click handled, no backtracking steps, words "shortest" or global "unreachable" not misleadingly asserted. Each step navigable via genuine observed link; separate result visible.
  - Verify: browser integration asserts the real fixture's recorded link labels, separate route, zero-click result, article-budget outcome and unavailable-path explanation. API path paging retains long route access.

**G5 — PASSED 2026-12-19.** A real fixture-backed search runs through the frontend and existing REST/SSE backend. The form, progress/stats, bounded React Flow tree, option inspector, ordered history, cancellation control, and separate exact path are implemented and browser-verified. Formatting, lint, typecheck, full unit/API suite and Playwright passed; frontend/backend/shared production builds passed. No live Wikipedia request was made. Stop here until the owner authorizes M6.

## 9. M6 — Approved visual design and animated traversal

**Depends on:** G5.

- [x] **T23 — Apply adaptive theme and component styles.**
  - Work: DESIGN semantic tokens, typography, spacing, status shapes/text, layout; adaptive system light/dark updates without ending/resetting the run. Match approved graph-first workspace with no unnecessary UI features.
  - Acceptance: both themes readable; system changes preserve active run and selected node; actual contrast and focus states checked, not color-only status.
  - Verify: visual/keyboard checks and theme-change browser test.

- [x] **T24 — Refine exploration canvas and vertical result hierarchy.**
  - Depends on T23. Desktop tree with side inspector; narrower screens stack inspector then exact path. Add graph pan/zoom, focus controls, manual selection, follow preference and jump links. Preserve bounded rendering and full access to all recorded data.
  - Acceptance: desktop and mobile maintain the approved vertical two-result arrangement; long titles handled; no unwanted page overflow; manual pan not overwritten; accessible alternative usable.
  - Verify: responsive browser checks, long/wide/deep fixture and keyboard tests.

- [x] **T25 — Implement event-driven DFS animations.**
  - Depends on T20–T24. Map real event states to node entry, forward travel, skipped/failed option status, labelled amber backtrack cue and final route highlighting. Use approved initial timing ranges, batch paint/layout when needed; preserve real history and authoritative counters. Honor reduced-motion and manual inspection.
  - Acceptance: no invented transitions/visits/reverse links; animation does not delay backend DFS; waiting, cancel and terminal states stop traversal motion appropriately; reduced-motion renders immediate equivalent state.
  - Verify: deterministic event replay and Playwright checks of forward entry, branch return, success highlight, cancellation, fast event bursts and reduced-motion behavior.

- [x] **T26 — Complete UI state and accessibility review.**
  - Depends on T23–T25. Review all DESIGN §12 checklist items including validation, loading, waiting, reconnecting, expired, terminal outcomes, keyboard focus, contrast, text alternative and responsive layout. Fix clipping/overlap; keep fixture/cache/live labels truthful.
  - Acceptance: approved adaptive theme, vertical layout, both result views and animations work together; relevant WCAG 2.2 AA checks meet design target; no unapproved modes/features.
  - Verify: Playwright responsive/keyboard/focus checks, contrast review and real fixture demo; document manual and automated outcomes.

**G6 — PASSED 2026-12-19.** The adaptive, responsive interface renders actual backend DFS events, observed article options and ordered returns; exact-path highlighting and reduced-motion behavior are verified. Unit/API and browser checks passed. One conservative live smoke resolved and parsed real Film and Marvel Comics pages within the configured request caps; the one-article budget correctly ended the run as `limit_reached`, with no path claim. At the G6 review, T27–T30 remained pending; the owner later authorized the final module and G7 passed on 2026-12-20.

## 10. M7 — Full verification, safe live smoke and local handoff

**Depends on:** G6.

- [x] **T27 — Run full deterministic acceptance and quality review.**
  - Work: trace every P0 FR and PRD §10 scenario plus DESIGN §12/RULES §9 to actual test/check results. Exercise all terminal states, exact labels/hrefs, directed cycles, true backtracking, alternative shorter path, limits, reconnection and ownership.
  - Acceptance: all applicable deterministic acceptance checks, TypeScript, lint, formatting, tests and production build pass; no fake or mocked UI substituted for required integration.
  - Verified 2026-12-20: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (16 files / 93 tests), `npm run test:e2e` (5 journeys), `npm run build` and `git diff --check` passed. Browser coverage includes required fields, fixture path and backtracking history, responsive theme/contrast/reduced motion, mobile Fit visible, zero-click, budget limit and cancellation with partial tree. The mobile resize journey passed 8 repeated runs. Existing API/DFS tests cover invalid/exhausted/incomplete states, SSE replay and ownership. Static Express hosting was separately integration-tested.

- [x] **T28 — Verify 100,000-node fixture and bounded UI.**
  - Depends on T27. Generate deterministic deep chain and broad/bounded stress fixtures; run up to 100,000 distinct nodes, validate exact counts/order/path, cancellation and memory ceiling behavior. Use paged/virtualized inspection, no full graph rendering. Test failure when a configured operational cap applies.
  - Acceptance: controlled algorithm completes full supported deep-chain budget without JS stack overflow, and appropriate broad fixture demonstrates bounded inspection/resources. Measure actual memory/time/responsiveness and record constraints. If limits prevent required fixture acceptance, document blocker and review safe adjustments; do not silently reclassify a capped run as a 100k pass.
  - Verified 2026-12-20 with no live requests: generated 100,000-node deep chain found at depth 99,999, with 100,000 visits, 99,999 exact path clicks and 300,000 events in 2.26 s; process RSS increased 448.7 MiB. The view-only iterative layout processed 100 of 100,000 nodes in 37 ms. A 10,000-option broad node stored 3,106,769 bytes and returned a 200-item page within the 8 MB/run ceiling. Cancellation retained 251 visits and no path. The retained API result may stop as `incomplete` before a full 100k event record exceeds storage; it does not drop evidence or misreport success.

- [x] **T29 — Conduct compliant small live Wikipedia smoke test.**
  - Depends on T13, T27–T28. Recheck current access requirements and approved limits/contact before enabling live search. Use bounded Film → Marvel Comics and optionally a small known route to inspect actual retrieved evidence; enforce all scheduler, cache, request/time caps. If a safe live test is unavailable, document the blocker and do not bypass controls.
  - Acceptance: actual live data provenance, ordered options and click evidence validated where available; truthful Found, limit, exhausted or incomplete outcome according to rules. No specific route, target hit or 100,000 live requests required; distinguish fixture/cached data.
  - Verified 2026-12-20 through production UI/API, after rechecking current Wikimedia API guidance, robots rules, contact configuration and existing serial limits. `Earth` → `Planet Earth (disambiguation)`: live `found`, 2 visits, 1 observed click, 693 source options, 4 API requests, 0 cache hits, 4,249 ms; recorded label and href were `Planet Earth (disambiguation)` and `https://en.wikipedia.org/wiki/Planet_Earth_(disambiguation)`. `Film` → `Marvel Comics` at budget 1: live `limit_reached`, 1 visit, 1 link examined, 456 source options, 4 API requests, 0 cache hits, 4,041 ms; no path was claimed. Both runs used the 100-request cap, 1-second minimum pacing, one active run, 15-second timeout and 180-second run cap. No large live crawl or bypass was used.

- [x] **T30 — Prepare local release and owner handoff.**
  - Depends on T27–T29. Serve built frontend + same-origin API from Express, test clean setup and local launch with documented prerequisites/environment/commands; include user guide, limitations, cache/run lifespan, responsible access and attribution/license information. Review security/dependency risks and clean diffs. Keep local binding unless separately approved.
  - Acceptance: owner can reproduce local app, enter both URLs, inspect live/fixture result distinctions, observe real traversal, use both result views and cancel safely. Required quality gates and release criteria verified; all known limitations identified.
  - Verified 2026-12-20: Express serves `frontend/dist`, assets, SPA routes and same-origin `/api`; the built app completed a three-article fixture path in Chromium. A clean temporary copy passed `npm ci`, `npm run build`, and a production same-origin Chromium fixture search with live mode disabled by default. README documents setup, safety limits, one-hour run retention, licensing, advisories and remaining limitations. `npm audit` reported 4 moderate transitive `css-what`/Cheerio advisories and 1 low Windows-only `esbuild` dev-server advisory, with 0 high/critical; no compatibility-breaking downgrade was applied. The final production JS bundle is 530.45 kB minified (165.86 kB gzip), above Vite's 500 kB warning threshold; no unnecessary splitting/refactor was done.

**G7 — PASSED 2026-12-20.** The verified local MVP passed its deterministic, browser, bounded stress, live smoke and clean-install/release checks. Remaining non-blocking limitations are the measured memory needed to materialize a full 100k result, the configured in-memory evidence ceiling, the reviewed dependency advisories and the existing bundle-size warning. This is a local MVP, not a public deployment or general-purpose high-volume crawler. Public hosting requires separate owner approval and deployment/security/capacity policy review.

## Post-release performance follow-up — 2026-12-20 (outside T01–T30)

> Current runtime status is recorded by UI Module 4 (§20): Guided DFS is the only supported traversal. Historical Strict-versus-Guided measurements below remain evidence about the earlier implementation and are not current selectable modes.

The owner requested a focused performance and partial-result correction after release. This follow-up does not add implementation task IDs or change the 30-task count.

- **Measured bottleneck:** strict serial request pacing made one-title-at-a-time identity resolution expensive: a controlled 50-sibling traversal spent about 100,000 ms waiting for pacing and used 101 API requests. Search profiling now reports identity-resolution time, parsing time, scheduler wait, network time, identity-cache hits and extracted-link-cache hits. Resolution time includes API waiting and network time; these fields overlap and should not be summed.
- **Bounded reuse:** MediaWiki title/redirect resolution batches contain at most 50 titles per API query, and DFS still consumes the recorded outgoing options in their original order. Bounded semantic caches reuse page identities and extracted observations across provider instances; the existing global serial scheduler, request/time/response limits and request pacing are unchanged.
- **Controlled comparison:** the same 50-sibling fixture completed 51 visits in the same DFS order. The single-title baseline used 101 requests and 100,000 ms scheduler wait; batched resolution used 52 requests and 51,000 ms scheduler wait. This measured fixture result does not promise equivalent latency on live Wikimedia.
- **Partial evidence and truthful endings:** entered nodes, extracted option counts and actual branch-return events now populate paged partial tree data before finalization. Cancelled, timed-out and incomplete runs retain that data and the exact terminal reason. Timeout cleanup clears the unfinished stack without generating synthetic parent returns; current depth becomes null, maximum depth stays recorded and the backtrack counter changes only for real branch-return events.
- **Small live samples:** a repeat `Earth` → `Planet Earth (disambiguation)` search found the same one-click route in 3 requests, with 2 visits, 1 identity-cache hit and 3,577 ms elapsed (940 ms resolution, 301 ms parsing, 587 ms scheduler wait and 2,661 ms network time). The prior same-route smoke used 4 requests and took 4,249 ms; live response variability means these two observations are not a latency guarantee. A `Film` → `Marvel Comics` run at budget 1 used 3 requests, recorded 1 visit and 1 examined link, and ended with the exact reason `Destination not found within 1 article visits`; it made no route claim. No large live crawl was run, and the configured responsible limits were unchanged.
- **Verification:** `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (16 files / 102 tests), `npm run test:e2e` (5 journeys), `npm run build` and `git diff --check` passed. Browser coverage confirms cancelled searches retain a partial tree; deterministic tests cover cached/batched resolution, unchanged option order, request timeout wording, exact request caps, and timeout cleanup without invented backtracks. The build retains the existing 532.35 kB minified JS chunk warning and Zod annotation notices.
- **Historical Fast Search proposal:** a separate depth-bounded DFS mode was proposed but not implemented. UI Module 4 later authorized the relevance-ranked Guided DFS described in §20, without a depth cutoff; the separate capped Fast Search proposal remains out of scope.

## Post-release Live Wikipedia-only provider follow-up — 2026-12-20 (outside T01–T30)

The owner authorized removing Fixture Demo from runtime use while preserving deterministic test providers. This follow-up changes neither the strict DFS algorithm nor Wikimedia request limits.

- Removed the frontend source selector, fixture instructions and associated empty layout space. Live access availability and the existing request safeguards remain visible; Start is disabled when live access is unavailable.
- The public start request defaults its provider field to `live` and rejects `fixture`. SearchManager now creates MediaWikiProvider as its default and only runtime provider. FixtureProvider remains available only through internal test dependency injection.
- Updated shared and backend contract/lifecycle/API tests to assert live-by-default behavior, fixture-mode request rejection and unchanged fixture-backed deterministic traversal tests. Updated Playwright to assert that provider radio controls and Fixture Demo are absent and that Start remains disabled without live configuration.
- Preserved the local `.env`, request pacing, request/time/response limits, retry behavior, cancellation, article budget, SSE, DFS ordering, React Flow and exact path behavior.
- Verification: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (16 files / 103 tests), `npm run test:e2e` (6 journeys), `npm run build`, and `git diff --check` passed. Build keeps existing Zod annotation notices and a 531.85 kB minified JS chunk warning. No live Wikipedia request was made.
- No T01–T30 task status changed. No commit or push was performed.

## Post-release Module 1 — performance analysis and Kiwix POC (complete, 2026-12-21)

The owner authorized one bounded performance analysis and an isolated Kiwix provider prototype. This module does not authorize production provider integration, SQLite or Module 2 work.

- Reviewed the current live provider and runtime profile: 50-title resolution batches, identity/redirect and extracted-link semantic caches, scheduler response cache, strict serial request pacing, request/time/response caps, iterative DFS, bounded SSE evidence and the React Flow window. The implementation limits remain unchanged.
- Set up `~/WikiPathData/{zim,database,metadata}` outside the repo. Downloaded the official English Wikipedia computer nopic December 2026 ZIM (686,145,859 bytes), verified its complete SHA-256 against Kiwix's official metalink and confirmed 48 GiB remained free. Extracted the official macOS arm64 Kiwix tools into the same external data area. Docker was not started; the temporary native server bound only to `127.0.0.1` and was stopped after the comparison.
- Added an isolated Kiwix HTTP reader and bounded benchmark script. The reader uses the existing Cheerio link extractor, preserves Kiwix-observed hrefs/order/labels, follows only bounded same-archive redirects, and reports separate local retrieval/parse timings. The benchmark accepts at most five article titles and uses the existing project's live configuration/scheduler rules. It is not imported by SearchManager and did not change the API, DFS, SSE or frontend.
- The final three-article comparison used six actual Wikipedia API requests (two per article on first read); repeated reads returned from two semantic cache hits and used zero API requests. A preliminary run while correcting namespace filtering used another six requests; those measurements are excluded from the report. The final run measured 3,081 ms average / 3,002 ms median first-read wall time for Live Wikipedia, versus 217 ms / 226 ms for Kiwix. Repeated live reads measured 0.72 ms / 0.78 ms, and repeated Kiwix reads 196 ms / 194 ms. These are small, one-off observations, and Kiwix disk state was not made cold.
- Canonical titles matched for Computer, Computer science and Artificial intelligence. Ordered link titles/labels did not: counts were 757 vs 504, 355 vs 196 and 853 vs 218 (live vs Kiwix); full ordered lists differed for all three. Revision IDs were unavailable in both returned observations, so revision-level equivalence is unverified. The prototype is not suitable as a drop-in exact-live DFS source on this evidence.
- Updated README and added `docs/PERFORMANCE.md` with the performance profile, benchmark tables, data provenance, safeguards, reproduction steps and limitations. `.env` was not read to output or edited; no dataset or binary is tracked.
- Verification: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (17 files / 109 tests), `npm run test:e2e` (6 tests), `npm run build` and `git diff --check` passed. The first unprivileged full unit/API run hit `listen EPERM`; the same suite passed with local socket permission. Build retains existing Zod annotation notices and the 531.85 kB minified Vite chunk warning.
- At Module 1 close, the branch was `performance-optimization`; `main` was not checked out or modified and no commit/push was made. The then-current stop instruction was superseded by the separate Module 2 authorization recorded below.

## Post-release Module 2 — persistent SQLite article cache (complete, 2026-12-21)

The owner authorized an optional persistent cache for the existing Live Wikipedia provider on 2026-12-21. Preserve the completed Module 1 Kiwix prototype as isolated research code. Do not change DFS order/semantics, API pacing or caps, cancellation, SSE, the frontend, or run-history storage. Keep benchmark databases outside Git. Preserve existing `.env` values; the specifically requested live enablement and operator contact were configured locally, and `.env` remains ignored.

- [x] Use the Node 24 built-in SQLite API to avoid a native npm dependency; configure the default external database path, 1 GiB budget and 24-hour TTL without replacing `.env` or changing unrelated settings.
- [x] Add source-separated article, complete-observation, ordered-link, redirect and metadata tables with indexes; use transactions and invalidate incompatible data/extraction versions.
- [x] Integrate in-memory → SQLite → existing MediaWiki lookup; expose cached historical provenance and count only actual requests as network requests. Cache errors fall through to the protected live provider.
- [x] Enforce the configured database budget and retain at least 25 GiB free; add Git ignores and document manual cleanup without touching the Kiwix archive.
- [x] Add deterministic tests for restart persistence, redirects, exact labels/order, expiration, version invalidation, source isolation, partial data, storage guards, provider fallback and zero-request persistent hits.
- [x] Run full formatting, lint, typecheck, unit/integration, Playwright and production build checks; inspect the final diff.
- [x] Run a bounded three-article cold Wikipedia / fresh-process SQLite / warm-memory benchmark with actual timing, request, cache, row and byte measurements; replay cached and uncached deterministic DFS over identical observations.

The successful live benchmark measured 4,844.890 ms average / 4,921.036 ms median per article cold; 5.625 / 4.329 ms warm from SQLite in a fresh backend-provider process; and 0.712 / 0.778 ms warm from memory. Cold made 6 API requests. Each warm stage made 0, with 6/6 cache hits and 100% request reduction. Average speedups were 861.36× (SQLite) and 6,803.56× (memory); the successful end-to-end benchmark script took 15,044 ms and the final SQLite file was 630,784 bytes. Cached and uncached deterministic DFS replay signatures matched, including visit order, two backtracks, option ordering and exact path evidence. A preliminary reporter attempt's request count was not captured and is excluded; its separate database was preserved. The application's default database was not touched.

Verified after the final benchmark-script correction: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (18 files / 121 tests), `npm run test:e2e` (6 journeys), `npm run build` and `git diff --check` all pass. Unit/API and Playwright suites needed local loopback permission. The build keeps the existing Zod annotation notices and 531.85 kB Vite chunk warning. The benchmark used the existing serialized scheduler, request pacing and maxlag setting; current Wikimedia API etiquette and API Usage Guidelines were reviewed. The contact is kept only in ignored local `.env`.

The selected `node:sqlite` API is Active Development in Node 24. This is a documented maintenance limitation. The warm-SQLite process boundary clears backend-provider memory, but the benchmark invokes the provider directly rather than measuring Express HTTP overhead or a full `server.ts` shutdown/start. No Module 3 work, Kiwix runtime integration, commit or push was performed.

## Post-release Module 3 — production Kiwix integration (complete, 2026-12-21)

The owner authorized production integration on `performance-optimization`. The source-aware order is memory cache → source-scoped SQLite → local Kiwix → protected Live Wikipedia fallback. The existing computer-focused ZIM, Kiwix reader and ordered extractor were reused; no dataset was downloaded. Kiwix and Live observations remain separate, Kiwix cache rows are versioned by ZIM SHA-256, and article/path evidence exposes source and snapshot provenance. The strict DFS traversal logic and frontend layout were preserved. Kiwix coverage is a subset of English Wikipedia; the adapter does not claim revision parity with current Live observations.

- [x] Inspected the existing archive and tool; used a loopback-only Kiwix server and verified storage stayed above the 25 GiB minimum (50 GiB available at final check).
- [x] Integrated Kiwix identity/redirect and ordered extraction into the runtime provider with source-specific SQLite rows and snapshot invalidation.
- [x] Handled missing pages, unavailable/corrupt/partial responses, cancellation and protected Live fallback.
- [x] Exposed article and path source/snapshot provenance in the existing interface without a layout redesign.
- [x] Added deterministic provider/cache/fallback/cancellation tests and a Kiwix-only DFS replay proving zero Wikipedia requests and identical recorded path behavior for cached and uncached observations.
- [x] Ran cold/warm retrieval benchmarks and bounded traversal budgets 100, 500 and 1,000; actual results, request counts, sample coverage and limitations are in PERFORMANCE.md.
- [x] Ran formatting, lint, typecheck, all tests, end-to-end tests, production build and diff checks; results are recorded below.

Measured retrieval: four of five representative titles were local (80% sample coverage). Direct Live cold averaged 2,898.466 ms/article and used 10 API requests; cold Kiwix averaged 157.067 ms/article and used zero API requests for the four local hits; warm SQLite averaged 2.519 ms/article and warm memory 0.320 ms/article, both at 100% cache-hit rate. The hybrid run avoided 8 of 10 API requests (80%). The five-title run took 24,254 ms total and its temporary SQLite database was 749,568 bytes before cleanup. Kiwix-only DFS found its recorded Ada Lovelace → Computer path after 37 visits at all three budgets, using zero Wikipedia requests; it also recorded one retrieval failure. Each traversal made 1,084 loopback Kiwix HTTP requests because candidate link identity checks are numerous. See PERFORMANCE.md for full tables and conditions.

Validation: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (19 files / 133 tests), `npm run test:e2e` (6 tests), `npm run build` and `git diff --check` passed. The build retains existing Zod annotation notices and the Vite warning for a 534.06 kB minified chunk exceeding 500 kB. No commit or push was made; Module 4 was not started. Wait for owner approval.

## Post-release Module 3.1 — retrieval pipeline optimization (complete, 2026-12-22)

At the start of this intermediate milestone, the owner directed work on `performance-optimization`, with no merge or Module 4 work. The later explicit Module 4 approval superseded that stop. Module 3.1 was subsequently committed and pushed as `fb80b0c` on that branch; it was not merged to `main`. Preserve the source-aware memory → SQLite → Kiwix → Live fallback hierarchy, exact link evidence/order, source/snapshot isolation, API safeguards, frontend design and strict DFS result semantics. Reuse the existing computer-focused ZIM and external database area; do not download data.

### Root cause analysis

- The preceding measured Kiwix-only Ada Lovelace → Computer run reported 1,084 local HTTP requests for 37 visits, only 48 examined links and 3,407 extracted options. This is a large request-to-traversal mismatch.
- `runDepthFirstSearch.preResolveOptions` looked ahead by up to 50 unresolved links. In the hybrid provider, this was wasteful on both Kiwix- and Live-sourced frames because each batch entry first probed the local ZIM. Repeated 302/redirect hops added to the actual HTTP count but were needed for canonical identity.
- Duplicate normalized candidates were queued independently, concurrent callers did not share an in-flight local request, and confirmed local 404s were not retained between provider instances. The existing positive memory and source-versioned SQLite caches could not answer a confirmed local miss.
- No evidence supported skipping required redirect resolution or adding a custom transport. Direct MediaWiki batching remains useful and is preserved; only hybrid candidate lookahead is disabled.

### Acceptance checklist

- [x] Record matched before/after runs against the same installed ZIM for all four pairs. Kiwix-only budgets 100/500/1,000 include cold, SQLite-warm and memory-warm; bounded hybrid cold tests use a 20-request per-search API cap.
- [x] Measure end-to-end duration, time to first traversal event, visits/sec, Kiwix/API requests, memory/SQLite hit rates, peak RSS, path length, outcomes, local source coverage and retrieval failures.
- [x] Reduce local HTTP calls by at least 90% where speculative checks existed: aggregate Kiwix-only cold requests fell 91.4%; hybrid cold requests fell 94.1% across all four scenarios. The two local misses in Kiwix-only Film/Marvel and Mathematics/Algorithm still need two input identity checks each.
- [x] Add tests for lazy hybrid and Kiwix resolution, normalized duplicate entries, in-flight deduplication, positive and expiring negative cache behavior, redirects/cancellation, source isolation and exact same-observation DFS replay.
- [x] Verify Live provider batching remains, source/snapshot isolation, hyperlink evidence/order, all four pairs, and safe local-miss fallback. No Live scheduler limit or protection changed.
- [x] Run format, lint, typecheck, all unit/integration tests, E2E, production build and diff checks. Update ARCHITECTURE, PERFORMANCE, TASKS and MEMORY with actual results and remaining limitations.

The Kiwix-only cold suite fell from 14,534 to 1,244 local requests (91.4% fewer) and from 80.15 s to 39.04 s of summed scenario time (2.05× faster) with identical outcomes, visits, backtracking and exact found paths. Warm SQLite local requests fell 19 → 0 and summed search time 841 → 378 ms; warm memory local requests fell 19 → 0 and summed search time 739 → 346 ms. Across the four 100-page hybrid cold searches, local HTTP requests fell 4,231 → 250 (94.1% fewer); Wikipedia remained 20 requests per search at the unchanged benchmark cap. The hybrid search set achieved a 1.11× speedup (9.6% less elapsed time) by summed per-search duration. Full rows, cache rates, coverage and caveats are in PERFORMANCE.md.

Module 3.1 checks passed at its closeout: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (19 files / 141 tests), `npm run test:e2e` (6 tests), `npm run build` and `git diff --check`. The build had dependency annotation notices and a Vite bundle-size warning. The owner later explicitly requested the Module 3.1 commit/push; it is now commit `fb80b0c` on `performance-optimization`. Module 4's final checks are recorded in the later Module 4 section.

## 11. Acceptance traceability

This table indexes the primary tasks; full underlying acceptance lists remain authoritative. T27 verifies all P0 requirements collectively.

| Requirement | Primary implementation/verification tasks |
|---|---|
| FR-01 — require both valid URLs | T03, T09, T16, T19, T27 |
| FR-02 — canonical identity/redirects | T04, T05, T09, T12, T27 |
| FR-03 — ordered content retrieval and link evidence | T10–T12, T07, T21–T22, T29 |
| FR-04 — exclude ineligible hyperlinks | T09–T10, T27, T29 |
| FR-05 — strict ordered DFS with backtracking | T05, T07–T08, T25, T27–T28 |
| FR-06 — unique visited pages, cycles and parents | T05, T07–T08, T21, T28 |
| FR-07 — first found, budget and zero-click | T05–T08, T15, T22, T27 |
| FR-08 — exact separate click hierarchy | T07, T16, T22, T27, T29 |
| FR-09 — live truthful metrics | T07, T15, T17–T18, T20, T25 |
| FR-10 — controls and cancellation | T06, T15–T16, T19–T20, T27–T28 |
| FR-11 — honest terminal status | T06–T08, T18, T20, T22, T26–T29 |
| FR-12 — bounded exploration tree, counts, actual return history | T07, T14, T16–T18, T21, T24–T28 |
| Architecture operational/safety constraints | T09–T18, T27–T30 |
| Design adaptive theme, vertical layout, animations | T21–T26, T27 |
| Rules continuous quality and agent discipline | All tasks; final review T27–T30 |

## 12. Progress tracker

Only T01–T30 count as implementation tasks. Current totals (approved planning baseline):

| Status | Count |
|---|---:|
| Completed | 30 |
| In progress | 0 |
| Blocked | 0 |
| Pending | 0 |
| Total | 30 |

Use the individual task checkboxes as the source of progress. Keep this summary synchronized. Planning work remains separately tracked under M0. The initial implementation baseline was 0/30 before T01 began.

For each completed or blocked task, record:

- Task ID and date.
- Status and relevant changed files.
- Actual test/check command(s) and observed outcomes; explicitly note unavailable checks.
- Acceptance evidence, important decisions/deviations and any remaining risks.
- Next approved task or blocker requiring owner input.

Save meaningful history in MEMORY.md (rather than duplicating every log here). Never prefill a passing result from an example.

## 13. Post-MVP backlog — not authorized

Do not implement these as part of P0. Require owner approval, updated product/design/architecture rules and separate acceptance tasks if chosen later.

| Candidate | Scope |
|---|---|
| P1 (FR-13) | Optional source-only exploration/1,000-article report |
| P1 (FR-14) | Additional interactive exploration and pause/resume, advanced event filtering |
| P1 (FR-15) | Machine-readable result export |
| P2 (FR-16) | Explicit separate BFS comparison mode |
| Future deployment | Public hosting only after shared-capacity, safety, privacy, security and access/attribution review |
| Future persistence | Consider alternative storage only after measured need and approval |

## 14. Approved roadmap decisions and change control

The project owner explicitly approved the algorithm-first approach, 30 implementation tasks, local-first release and review after every milestone.

| Decision | Approved baseline |
|---|---|
| Build sequence | Algorithm-first, controlled fixtures before live-provider integration and UI |
| Delivery milestones | Eight milestones including planning, with 30 implementation tasks and explicit quality gates |
| Review cadence | Review each verified milestone with the owner before moving on, including demonstrations, acceptance evidence, actual test results, blockers and next steps. No separate approval for routine tasks; major changes require approval. |
| Initial release | Local-first MVP; no public deployment in these tasks (already required by baselines) |

This is the approved version 1.0 roadmap baseline. The approved choices do not change product scope. Initial status was 0/30 with planning readiness pending. The owner authorized T01–T08 and later extended authorization through T18, T19–T22, T23–T26, and T27–T30. G0 and G1–G7 are recorded as passed; all T01–T30 are verified complete. Exact dependency versions, extraction selectors and compliant operational settings were verified and recorded in MEMORY.md. The release is local-only; public deployment was not authorized.

## 15. Post-release Module 4 — Guided DFS (complete, 2026-12-22; historical implementation stage)

Owner authorization: implement Guided DFS while preserving strict mode, the retrieval hierarchy, request safeguards, source provenance and frontend layout. Module 3.1 was already committed and pushed as `fb80b0c` on `performance-optimization`. After Module 4 approval, Module 4 was committed and pushed as `2d9cbef` on this branch; neither was merged to `main`.

- [x] Shared contracts accept `strict` and `guided`; omission defaults to strict, and job results record the mode.
- [x] Strict mode retains original option order. Guided mode uses an additional per-frame index order, stable score ordering and original-order ties. Original link records and `orderIndex` remain unchanged.
- [x] Score exact canonical destination identity highest; score normalized exact titles/labels next; otherwise use local title, token, label and context evidence. Keep all options; no network-based per-candidate semantic calls.
- [x] Preserve canonical identity verification, path reconstruction, cycles/backtracking, budget, cancellation, exact hyperlink evidence and source/snapshot boundaries.
- [x] Add the traversal selector, guided explanation and score/reason inspector without changing the established layout.
- [x] Add unit, service, API, contract and Playwright coverage for strict regression and guided mode behavior.
- [x] Run the isolated Kiwix-only cold/SQLite-warm/memory-warm and hybrid cold matrix for seven pairs at budgets 100/500/1,000 with the same existing ZIM. No dataset was downloaded.

The complete measured results, outcomes, rates, memory and limitations are in PERFORMANCE.md. Summary: Kiwix-only cold request count 2,709 → 63 (97.7% lower), summed search duration 82.89 → 2.70 seconds (30.7× lower), and found scenarios 7/21 → 9/21. In hybrid cold runs, local requests were 1,682 → 66 (96.1% lower), Wikipedia API requests 80 → 30 (62.5% lower), summed search duration 151.59 → 47.97 seconds (3.16× lower), and Found outcomes 0/21 → 21/21. In SQLite-warm hybrid runs Guided made zero local/API requests, versus Strict's 40 local and 80 API requests; only Guided found the destination in all 21 runs. In memory-warm hybrid runs both modes made zero provider requests, with Guided finding 21/21 and Strict 0/21. These are bounded observations from one computer-focused ZIM and live Wikipedia snapshot; they do not establish general success rates.

Final verification at the Module 4 checkpoint passed: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (**20 files / 150 tests**), `npm run test:e2e` (**7 tests**), `npm run build` and `git diff --check`. The first sandboxed unit run failed only because localhost binding returned `EPERM`; with local fixture-server socket access it passed. Production build emitted the existing third-party Zod annotation notices and a Vite chunk-size warning (536.49 kB minified). The branch was then at `fb80b0c` with Module 4 changes uncommitted. The owner subsequently requested Module 4 be committed and pushed as `2d9cbef`; it was not merged to `main`.

## 16. Post-release Module 5 — final integration and production readiness (complete, 2026-12-22; historical dual-mode verification)

Owner authorization: validate the completed Strict and Guided DFS implementation, source-aware retrieval and local production start. The work remained on `performance-optimization`; Module 4 was verified at `2d9cbef` on origin. No merge or deployment was performed, and no dataset was downloaded.

- [x] Read current requirements and inspect existing source and tests before edits. Preserve the existing `.env`, external ZIM and database. Add `.zim` and related archive names to Git ignore; test that a corrupt configured SQLite file disables persistence without preventing SearchManager startup. Extend the cancellation E2E journey to cancel and start a fresh search.
- [x] Resolve canonical Live Wikipedia identities before the sample: Film 21555729 → Marvel Comics 20966; India 14533 → Artificial intelligence 1164; Albert Einstein 736 → Computer science 5323; Mathematics 18831 → Algorithm 775; Python (programming language) 23862 → Machine learning 233488; Cricket 25675557 → Physics 22939; Sahara 325363 → Cryptography 18934432; Mona Lisa 70889 → Graph theory 12401.
- [x] Verify two additional challenging sources had no direct title-target hyperlink in their recorded source options: Sahara (505 options) → Cryptography and Mona Lisa (247 options) → Graph theory. These were bounded, snapshot-specific observations.
- [x] Run 32 isolated cold-cache scenarios across the eight pairs, Strict/Guided DFS, Kiwix-only/hybrid sources, 100-article budget and an eight-Wikipedia-request cap per run. The existing 1,000 ms scheduler interval, timeout, retries, cancellation, response cap and source separation remained active. Record full outcomes and metrics in PERFORMANCE.md.
- [x] Re-run the five Guided-found hybrid paths and verify every edge against the recorded option ID, canonical target, exact label/href and article-level source/snapshot. All five checks passed. Routes: Film → Comic book → Marvel Comics (2 clicks); India → Artificial intelligence (1); Albert Einstein → Philosophy of science → Non-science → History of science → Computer science (4); Mathematics → Algorithm (1); Python programming language → Horovod → Comparison of deep learning software → Machine learning (3, from Kiwix snapshot). These are the actual observed routes for these runs, not universal routes.
- [x] Verify resilience in tests: unavailable Kiwix and missing pages; corrupt or unavailable extraction; Live failures/retries and request-cap handling; SQLite read/write/initialization failures; cancellation and restart; active-run guard; invalid URLs; same source/destination; truthful incomplete and limit outcomes; source/snapshot evidence.
- [x] Preserve and verify the existing UI: both traversal modes, theme adaptation, live progress, tree, backtracking, candidate inspector, exact path, source labels/snapshot, responsive layout, cancellation and restart. No frontend redesign.
- [x] Document complete npm setup, environment variables, Live/Kiwix configuration, official Kiwix tools installation location, external data exclusions and local production startup. Verify a built app launched with `npm start` at loopback using Live/Kiwix-disabled overrides; `/api/health` returned `ok` and `/` returned HTTP 200.
- [x] Final checks: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (**20 files / 151 tests**), `npm run test:e2e` (**7 tests**), `npm run build` and `git diff --check` all passed. Build warning remains: 536.49 kB minified / 167.37 kB gzip. No split was made because it would not reduce shipped JavaScript and no measured benefit was established.

The bounded hybrid sample found 5/8 routes with Guided and 0/8 with Strict; all Strict outcomes were incomplete except Python → Machine learning, which reached its 100-article limit. Kiwix-only resolved both pair inputs for 1/8 sample pairs; Guided found that Python → Machine learning route, while Strict reached the limit. In the paired cold hybrid aggregate, Guided reduced mean duration from 9.50 s to 6.72 s, Kiwix requests from 257 to 37 (85.6%), and Wikipedia API requests from 56 to 40 (28.6%), while scoring averaged 16.3 ms per run. The observed 5/8 result is a small current-Wikipedia sample and does not generalize. Three Guided hybrid pairs and seven Kiwix-only pairs remained incomplete; incomplete is not global unreachability. See PERFORMANCE.md for every pair and the source coverage caveats.

The production readiness recommendation is **local-only**. The owner subsequently authorized final integration: Module 5 was committed and pushed, and `performance-optimization` was fast-forwarded into `main`. The feature branch remains preserved. Public deployment still needs separate owner approval.

## 17. Post-release UI Module 1 — interface restructuring (complete, 2026-12-22)

Owner authorization: remove the visible article inspector, accessible article list, and traversal/backtracking history panel; give React Flow the full content width and a taller responsive canvas; preserve graph keyboard access, existing results, and backend evidence. This is separate from the older performance Module 1 Kiwix prototype.

- [x] Review AGENTS.md and current PRD, ARCHITECTURE, DESIGN, RULES, TASKS and MEMORY; inspect the clean starting branch and run the baseline browser suite (7/7 passed).
- [x] Remove the visible inspector column and list/history presentations while retaining selected-node state, option fetching, inspector markup and option/relevance rendering logic for a future approved Module 3 view.
- [x] Keep the React Flow tree full-width; increase canvas height responsively; preserve minimap, pan, zoom, fit/focus controls, follow-current behavior, source/path highlighting and exact navigation path.
- [x] Add article, depth and status labels plus `aria-pressed` to graph-node buttons. Verify keyboard node selection and follow-current state in Playwright.
- [x] Keep backend tree/options/history endpoints, SSE event processing, recorded backtracking, traversal state, path reconstruction, source provenance, API contracts and all traversal algorithms unchanged.
- [x] Update product, architecture, design, rules, task and memory documents to record the staged UI change and later-module dependencies.
- [x] Verify fixture-backed strict/guided paths, preserved API option/history evidence, cancellation/restart, themes, viewport controls, responsive canvas width/height, no horizontal overflow and no browser console/page errors.
- [x] Final checks passed: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (**20 files / 151 tests**), `npm run test:e2e` (**7 tests**), `npm run build` and `git diff --check`. Build retains two dependency annotation notices and the existing Vite warning (534.23 kB minified; 166.82 kB gzip).

Changed files: `frontend/src/main.tsx`, `frontend/src/style.css`, `tests/e2e/smoke.spec.ts`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md`, `docs/RULES.md`, `docs/TASKS.md` and `docs/MEMORY.md`. No live Wikipedia requests, backend changes, algorithm changes, commits or pushes were made.

Known at the Module 1 closeout: the graph displayed only the first 100-node window, and removing the list removed its visible paging control. The later owner-authorized UI Module 2 retained that cap and the first-visit layout. Full tree and ordered event records remain available from their existing APIs. UI Module 3 may restore inspection through a full-screen view only after approval.

## 18. Post-release UI Module 2 — Exploration Tree Redesign & Theme Support (complete)

Owner authorization: continue on `ui-ux-improvements`, preserve UI Module 1, apply the finalized oval nodes, dashed smooth Bézier edges and hierarchical tree, add event-driven traversal/backtracking animation and a complete explicit light/dark theme toggle, and keep the existing 100-node canvas cap. No UI Module 3 work is authorized.

- [x] Review AGENTS.md and current project documentation; inspect the existing UI Module 1 state and keep its hidden inspector, article list and history panel hidden.
- [x] Apply the finalized oval node shape and smooth dashed Bézier first-visit edges while preserving first-visit hierarchy and the existing layout algorithm.
- [x] Keep source, destination, current, visited, failed and backtracked states text-labelled and visually distinct; retain actual visit/return cues and reduced-motion behavior.
- [x] Add dark-default and light theme palettes, labelled toggle, localStorage persistence, and React Flow canvas/node/edge/minimap/control/attribution adaptation. Theme changes retain run, selected node, exact path and metrics.
- [x] Preserve responsive layout, accessible node selection, path, stats, follow-current, and the 100-node display cap. No DFS, provider, cache, database, API contract or shared type changed.
- [x] Measure the existing 100,000-node synthetic layout test: it lays out exactly 100 nodes in 26 ms in the observed isolated run; the display cap was not changed.
- [x] Verify default and saved themes, OS-theme independence, palette contrast, React Flow colors, path/state retention and mobile behavior using deterministic fixtures.
- [x] Final checks passed: `npm run format:check`, Markdown Prettier check, `npm run lint`, `npm run typecheck`, `npm test` (**20 files / 151 tests**), `npm run test:e2e` (**8 tests**), `npm run build` and `git diff --check`. Build output: 536.12 kB minified / 167.42 kB gzip, plus two upstream Zod annotation notices and the existing Vite 500 kB chunk warning.

Changed files: `frontend/src/main.tsx`, `frontend/src/style.css`, `tests/e2e/smoke.spec.ts`, `package.json`, `playwright.config.ts`, `README.md`, `AGENTS.md`, and `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md`, `docs/RULES.md`, `docs/TASKS.md`, `docs/MEMORY.md`, and `docs/PERFORMANCE.md`.

Limitation: only the first 100 recorded articles render in the tree. Deep-run nodes and ordered history remain available through existing paged APIs but have no visible tree-window navigation after Module 1 removed the list. Module 3 inspector work is recorded below. No commit or push was made.

## 19. Post-release UI Module 3 — Full-Screen Article Inspector (complete; historical state before UI Module 4)

Owner authorization: continue on `ui-ux-improvements`, preserve UI Modules 1–2, add a full-screen article inspector using existing node/options records, and stop before UI Module 4. Do not commit or push. No backend, DFS, provider, caching, SQLite, API contract or shared type changes.

- [x] Open from every visible node using click or native Enter/Space activation. Keep the canvas mounted and active search state intact. Make the underlying application inert while open; add named close and Escape support, focus entry/trapping, and focus/viewport/zoom restoration.
- [x] Display recorded canonical article title/URL, depth/status, parent, observed-option and visited-child counts, extraction state, article/observation provenance and snapshot, and parent/child relationships from loaded tree records. Identify nodes outside the 100-node tree window without inventing details.
- [x] Use the existing same-origin paged options route. Preserve extraction order, support five-item UI pagination, search across stored option pages, visited/not-visited filtering and actual option status. Render Guided score/rank/reasons only when present. Include loading, retryable error, empty and no-match states.
- [x] Preserve live search during inspection. Tree updates refresh recorded article information without closing the inspector; option refreshes read stored evidence only. No Wikipedia request is made to open, search or filter an inspector.
- [x] Keep the existing dark/light theme and responsive design. The modal uses current semantic tokens and fits narrow layouts.
- [x] Add deterministic E2E coverage using a dedicated fixture API and web port pair (`3103`/`5179`) with Playwright server reuse disabled. Existing port `5175` was observed occupied before testing; the new fixture ports were checked free. A 60-option fixture proves backend cursor paging and cross-page search without an external Wikipedia call.
- [x] Focused E2E verification passed for keyboard open, modal details and relationships, order/pagination/search/filter, Escape, focus and viewport restoration, theme, and inspection during a fixture traversal. Full suite results are recorded after final verification.
- [x] Final verification passed: `npm run format:check`; Prettier check for README, AGENTS and current docs; `npm run lint`; `npm run typecheck`; `npm test` (**20 files / 151 tests**); `npm run test:e2e` (**11/11 Playwright journeys**); `npm run build`; and `git diff --check`. The fixture suites used loopback API `3103` and web `5179` with server reuse disabled and made no Wikipedia requests.
- [x] Production build passed with a **545.41 kB minified / 169.60 kB gzip** frontend JavaScript bundle. The existing Vite 500 kB chunk warning and two upstream Zod annotation notices remain; no chunk-splitting or unrelated optimization was attempted.

Changed files in this milestone: `frontend/src/main.tsx`, `frontend/src/style.css`, `tests/e2e/server.ts`, `tests/e2e/smoke.spec.ts`, `package.json`, `playwright.config.ts`, `README.md`, `AGENTS.md`, and `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md`, `docs/RULES.md`, `docs/TASKS.md`, `docs/MEMORY.md`, and `docs/PERFORMANCE.md`. No backend or shared-contract file changed.

Known limitations: the inspector can be opened only for nodes in the existing first 100 visible canvas records. Parent/child navigation in the dialog uses nodes in that same loaded tree page. Searching or status-filtering can load all stored option pages for the selected article into client memory; the endpoint and run store remain bounded. Article URLs intentionally open Wikipedia only when the user activates the explicit link. No commit or push was made.

## 20. Post-release UI Module 4 — Guided DFS exclusivity and traversal enhancements (complete)

Owner authorization: continue on `ui-ux-improvements`, remove Strict DFS as a supported mode and selector, retain the working Guided depth-first algorithm, improve truthful traversal/path visualization, preserve Modules 1–3 and stop before UI Module 5. No commit, push or merge is authorized in this milestone.

- [x] Audit current traversal implementation and mode references. The existing relevance scorer and stack-based DFS engine were reused; the algorithm now always ranks candidates through the existing deterministic guided ranker.
- [x] Remove `traversalMode` from public input/job contracts and internal job plumbing. Strict object validation rejects obsolete explicit `strict` and `guided` values; omission means the only algorithm, Guided DFS. Keep negative contract/API tests to prove rejection.
- [x] Remove the frontend mode selector/state and replace mode-dependent copy with a permanent explanation that Guided DFS prioritizes relevant links but does not guarantee a shortest path. Preserve inspector score/rationale evidence.
- [x] Preserve original hyperlink records/order indexes while using a separate deterministic candidate order. Tests cover exact destination ranking, ties, cycles, backtracking, cancellation, budgets, and exact observed path reconstruction.
- [x] Derive successful-path node/edge emphasis only from recorded reconstructed navigation steps. Keep unsuccessful branches visible, distinguish destination and active traversal states, retain real entry/backtracking cues, and preserve reduced-motion behavior.
- [x] Respect the 100-node canvas cap. Fetch only the bounded additional path page needed for a 99-step visible window; report route articles beyond it and do not imply hidden articles/edges are drawn. Fix path pagination to consume the actual `{ summary, steps: Page }` response shape.
- [x] Add local fixture E2E coverage for Guided-only UI, actual path highlighting, hidden path count at the display cap, and inspector compatibility. Fixture servers use the isolated configured Playwright ports; no live Wikipedia search is used.
- [x] Run `npm run format:check`, Prettier over the modified Markdown, `npm run lint`, `npm run typecheck`, `npm test` (**21 files / 153 tests**), `npm run test:e2e` (**12 Playwright tests**), `npm run build`, and `git diff --check`; all passed. Build output was **545.43 kB minified / 169.71 kB gzip**, with the existing >500 kB Vite warning and two upstream Zod annotation notices.

### UI Module 4 boundaries and remaining limitations

Guided DFS is a genuine stack-based depth-first traversal using relevance priority and original position for deterministic ties. It still explores low-ranked candidates when higher-ranked branches are exhausted, performs canonical identity checks before accepting a destination, and returns only a route proven by observed link records. It does not guarantee the shortest route. Successful-path highlighting is limited to actual path steps whose nodes/edges are in the first 100 displayed articles; the interface reports the number of hidden route articles, while undisplayed tree branches remain available through existing paged APIs. Large-scale tree rendering remains deferred to UI Module 5. The existing node cap, providers, caching, request limits, databases and extraction behavior were preserved.

## 21. Post-release UI Module 5 — performance optimization and final integration

Owner authorization: continue on `ui-ux-improvements`, preserve UI Modules 1–4, remove the fixed 100-node restriction with bounded progressive access, keep long exact paths and destination navigation truthful, bound inspector option-search memory, measure rendering/layout/browser behavior at 100/500/1,000/5,000 articles, inspect production bundle composition, and stop before commit/push/merge. The earlier 100-node acceptance statements in UI Modules 1–4 are historical and superseded by this module.

- [x] Inspect current Git status and read AGENTS.md plus PRD, architecture, design, rules, tasks, memory and performance documentation before edits.
- [x] Measure the previous first-100 layout and existing full-tree fixture baseline; trace the 5,000-article slow search to repeated full-history serialization in the run store.
- [x] Replace the 100-node request/layout window with 200-record cursor pages, visible loaded/total status, explicit progressive loading, loaded-title search and canonical destination navigation.
- [x] Keep node positions fixed as pages append and enable React Flow viewport-aware rendering. Extend the 102-node successful-path test and run all 100, 500, 1,000 and 5,000 article fixtures.
- [x] Keep the exact path in its separately paged API view; apply canvas highlighting only to loaded exact path nodes and option-ID edges and state when tree/path records are still unloaded.
- [x] Bound high-degree option search/manual browsing to one 50-option API batch, scan saved API pages in original order, abort obsolete scans, and test a 2,000-option article without external requests.
- [x] Preserve run-store caps and implement incremental event byte accounting. Add a 1,000-event exact-size regression test.
- [x] Split production JavaScript by measured dependency composition instead of changing Vite's chunk warning threshold.
- [x] Record repeated local fixture timings, mounted-node counts, zoom response, browser-reported heap, option-search performance and chunk sizes in PERFORMANCE.md, with baseline and measurement limitations.
- [x] Update PRD, ARCHITECTURE, DESIGN, README, AGENTS and MEMORY to supersede the old cap and document the implementation.
- [x] Final checks passed: `npm run format:check`; Prettier Markdown check for README, AGENTS and docs; `npm run lint`; `npm run typecheck`; `npm test` (**22 files / 158 tests**); `npm run test:e2e` (**12/12 journeys**); `npm run test:e2e:performance` (**2 tests**, 100/500/1,000/5,000 deep fixtures repeated three times, 2,000-option inspector fixture); `npm run build`; and `git diff --check`. The build emits 353.14 kB app, 193.26 kB React Flow and 3.61 kB scheduler JS chunks with no Vite size warning; two upstream Zod annotation notices remain.

Module 5 remains on the `ui-ux-improvements` branch without commit, push, merge, live Wikipedia search or dataset download. Final local-release readiness and remaining limits are recorded in PERFORMANCE.md. Stop for owner review after the final checks.
