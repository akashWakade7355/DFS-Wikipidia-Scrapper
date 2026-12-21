# WikiPath — Development Memory

| Field | Value |
|---|---|
| Document | MEMORY.md |
| Version | 1.0 |
| Status | Active implementation handoff |
| Current workspace | `/Users/akashvikaswakade/Desktop/DFS-Wikipidia-Scrapper` |
| Last updated | 2026-12-21 |

## Current snapshot

- G0 passed on 2026-12-19. The owner authorized T01–T08, T09–T18, T19–T22, T23–T26, and T27–T30. All 30 implementation tasks and gates G1–G7 are verified complete as of 2026-12-20.
- Planning baselines reviewed in this workspace: PRD v1.3; ARCHITECTURE and DESIGN v1.1; RULES v1.0; TASKS v1.1; root AGENTS.md v1.1. T01–T30 and G1–G7 remain complete.
- Runtime search source is Live Wikipedia only. The frontend has no provider selector, omitted provider selection resolves to live, and public fixture requests are rejected. FixtureProvider remains available only through internal test injection. The ignored local `.env` is preserved and its contact value is intentionally not recorded here.
- The original M7 release is recorded in commit `27d57c1`. The owner-authorized performance and live-only provider follow-ups in this workspace are local and uncommitted; `.env` remains ignored and excluded from tracked files.
- Local release runs from `npm start` after `npm run build`, binding to `127.0.0.1:3001` by default. Development remains `npm run dev` at `127.0.0.1:5173`. The release is local-only; public deployment was not authorized.
- Known non-blocking constraints: a fully materialized 100,000-node DFS result used about 449 MiB additional RSS; the 8 MB/run and 32 MB aggregate in-memory store can stop a larger retained run as incomplete. `npm audit` still reports 4 moderate transitive `css-what`/Cheerio findings and 1 low Windows-only `esbuild` development-server finding. The latest production JavaScript bundle is 531.85 kB minified, over Vite's 500 kB warning threshold. Earlier G7 and performance-follow-up measurements (530.45 kB and 532.35 kB) remain in their dated records. Details and observed checks are below and in README.
- Owner-authorized performance follow-up: live request profiling, batched/cached identity resolution, retained partial trees, and exact terminal reasons are implemented and verified below. Fast Search remains a proposal only; it would reorder candidates and impose a depth cutoff, so it needs separate owner authorization.
- **Module 1 performance analysis and Kiwix POC completed 2026-12-21** on `performance-optimization`. The isolated prototype is not used by SearchManager or the public API. The verified 686,145,859-byte Kiwix archive and native tool remain under `~/WikiPathData`, outside Git; the loopback-only server is stopped. Module 2 had not started at that historical point; its later authorization and current status are recorded below.
- **Module 2 SQLite article cache is complete (2026-12-21)** on `performance-optimization`. The bounded three-article live benchmark and deterministic cached/uncached DFS replay passed. The operator contact remains only in ignored local `.env`; its value is not recorded here. No commit or push has been made.

## Verified task log

### T09 — Validate inputs and resolve canonical articles (complete, 2026-12-19)

- Added shared HTTPS English Wikipedia `/wiki/` URL validation and independent backend parsing. Resolution requests use only the fixed read-only Action API endpoint, validate MediaWiki response structure, require main-namespace page identities, preserve normalized/redirect chains and distinguish missing pages, invalid input, API failures and temporary outages. Fragments are ignored; only known tracking query parameters are accepted.
- Tests use mocked API responses only. Updated DFS test input helper to supply approved article URLs while preserving fixture provider semantics; redirect evidence now retains case normalization.
- Commands/results: `npx vitest run backend/test/article-resolver.test.ts backend/test/dfs.test.ts shared/test/contracts.test.ts` — 3 files / 39 tests passed; `npm run format:check`, `npm run lint`, `npm run typecheck` — passed. Full suite was also run before fixes and failed due the two issues noted above; the focused relevant suites passed after fixes. Build not run for this task.
- No live Wikipedia request was made; live access remains disabled pending T13 policy/contact verification. Contact email is still outstanding.
- Changed files: `shared/src/index.ts`, `shared/test/contracts.test.ts`, `backend/src/services/article-resolver.ts`, `backend/test/article-resolver.test.ts`, `backend/test/dfs.test.ts`.
- Next: T10 — ordered HTML extraction with deterministic fixtures.

### T10 — Implement article-content link extraction (complete, 2026-12-19)

- Added Cheerio 1.2.0 pinned in the backend workspace and a parser that scans `.mw-parser-output` in DOM order. It excludes known reference/navigation/site elements, red links, external/unsafe URLs, known non-main namespaces, same-article links and duplicate targets while preserving the first original href, safe click URL, actual anchor/ARIA label, preceding heading context and unresolved target status. Eligible content tables remain included. Missing article markup yields partial extraction with an unknown option count.
- Deterministic HTML tests cover ordering, table inclusion, excluded elements, fragment/underscore duplicates, main-namespace colon titles, missing labels and partial markup.
- Commands/results: `npx vitest run backend/test/article-link-extractor.test.ts backend/test/article-resolver.test.ts backend/test/dfs.test.ts shared/test/contracts.test.ts` — 4 files / 44 tests passed; `npm run lint` and `npm run typecheck` — passed. Formatting was applied to changed source/test files. Global format/build not run for this task.
- No live calls. `npm install` added the pinned parser; npm reported 4 moderate audit findings and one transitive package deprecation. These were install output, not investigated as this task does not require audit remediation; follow up if the dependency policy requires it.
- Changed files: `backend/package.json`, `package-lock.json`, `backend/src/services/article-link-extractor.ts`, `backend/test/article-link-extractor.test.ts`.
- Next: T11 — global scheduler/cache and request safety.

### T11 — Implement global request scheduler and cache (complete, 2026-12-19)

- Added one serial Wikipedia API scheduler that permits only fixed-endpoint GET requests, requires a WikiPath User-Agent containing an operator email when enabled, applies global minimum pacing, per-run request/time caps, request timeout, streaming response byte cap, bounded retries with exponential backoff and Retry-After/maxlag handling, abort propagation and a bounded LRU/TTL response cache. The exported default singleton is explicitly disabled; no credentials or contact are configured.
- Tests use mocked fetch/wait/clock and cover serialized calls, cache hit and expiry, pacing, fixed endpoint, User-Agent, request caps, Retry-After/maxlag, oversized bodies, and cancellation in queue and in flight.
- Commands/results: `npx vitest run backend/test/wikipedia-request-scheduler.test.ts backend/test/article-resolver.test.ts` — 2 files / 22 tests passed; `npm run format:check`, `npm run lint`, `npm run typecheck` — passed.
- No live calls. Until T13 validates settings/contact, live request creation remains disabled.
- Changed files: `backend/src/services/wikipedia-request-scheduler.ts`, `backend/test/wikipedia-request-scheduler.test.ts`.
- Next: T12 — compose existing resolver, extractor and scheduler as a GraphProvider.

### T12 — Integrate MediaWikiProvider (complete, 2026-12-19)

- Added a GraphProvider using the existing resolver, request scheduler and ordered extractor. It performs rendered `action=parse` reads by resolved page ID, verifies the returned page ID, records revision/retrieval evidence, returns partial extraction honestly and preserves live-versus-cached provider provenance and request/cache metadata. DFS behavior and shared provider contracts are reused; no fixture fallback exists in this provider.
- Integration tests drive the existing DFS through mocked query/parse API responses and assert a real first-discovered path, exact labels/hrefs/context/redirect evidence, request counts, cached provenance and unknown option counts for absent content markup.
- Commands/results: `npx vitest run backend/test/mediawiki-provider.test.ts backend/test/dfs.test.ts` — 2 files / 21 tests passed; `npm run format:check`, `npm run lint`, `npm run typecheck` — passed.
- No live calls. The default scheduler remains disabled.
- Changed files: `backend/src/providers/mediawiki-provider.ts`, `backend/test/mediawiki-provider.test.ts`.
- Next: T13 — review Wikimedia access rules, configure contact and validate conservative live settings; present the G3 gate before starting T14.

### T13 — Validate live-operation configuration before real requests (complete, 2026-12-19)

- Reviewed current official Wikimedia API etiquette, API usage guidelines, User-Agent policy, Terms of Use and English Wikipedia `robots.txt` on 2026-12-19. The controls implement serial GETs to the documented Action API, a descriptive `WikiPathBot` User-Agent with an operator contact, one global paced scheduler, caching, `maxlag=5`, bounded exponential retry and honoring Retry-After; proxy 503s without a Retry-After header are not retried. The reviewed policy requires honoring throttling, avoiding harmful concurrent traffic, current operator contact and applicable content licenses; attribution will use the recorded article title and source link, with revision evidence retained.
- Validated conservative settings: 100 requests/run, 15 s request timeout, 1 s minimum interval, 180 s run cap, 5 MB response cap, two retries with 5 s base delay, five-minute cache TTL, 32-entry/10 MB cache. Configuration accepts an explicit live flag and refuses live mode without a syntactically valid contact. `.env.example` keeps live mode false and contact empty.
- The actual project email has not been provided. This is recorded as a live-access blocker, not a bypass: no live call was made, and no live use is enabled. The provider and safety controls passed mock-based verification; M7 remains the place for any compliant small live smoke after contact is supplied.
- Commands/results: `npx vitest run backend/test/wikipedia-config.test.ts backend/test/wikipedia-request-scheduler.test.ts backend/test/mediawiki-provider.test.ts` — 3 files / 13 tests passed; full M3 gate `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (9 files / 62 tests) and `npm run build` — all passed.
- Policy sources reviewed: [API Etiquette](https://www.mediawiki.org/wiki/API:Etiquette), [API Usage Guidelines](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_API_Usage_Guidelines), [User-Agent Policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy/en), [Terms of Use](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use/en), and [English Wikipedia robots.txt](https://en.wikipedia.org/robots.txt). The wildcard robots group disallows `/w/`; this implementation uses the documented Action API endpoint rather than crawling rendered article URLs, with the reviewed API usage guidance and conservative caps applied. No high-scale crawl is authorized or performed.
- G3 review: **passed 2026-12-19**. Mocked provider integration and all safety checks passed; no live request was required for this gate. Live mode remains disabled pending the project contact.
- Changed files: `backend/src/services/wikipedia-request-scheduler.ts`, `backend/src/services/wikipedia-config.ts`, `backend/test/wikipedia-request-scheduler.test.ts`, `backend/test/wikipedia-config.test.ts`, `backend/test/mediawiki-provider.test.ts`, `.env.example`.
- Next: T14 — bounded in-memory run storage and stable paged reads.

### T14 — Implement in-memory run store and retention (complete, 2026-12-19)

- Added bounded in-memory job/evidence storage with 20-job, 8 MB/record, 32 MB total and one-hour terminal retention defaults. Active records are not evicted or expired; expired runs return an explicit error. Event appends require consecutive validated sequence numbers and reject new evidence before exceeding limits, preserving the prior coherent prefix. Terminal result save is immutable; source/result evidence is cloned at store boundaries.
- Added owner isolation, total byte accounting, bounded 200-item pages and HMAC-protected opaque cursors bound to job/collection/node. Ordered node, event, option and exact-path step pages read only stored data. A bounded expired-ID set distinguishes recently expired runs from unknown IDs.
- Tests cover owner isolation, exact terminal result/event retention, stable node/option pages, invalid/cross-collection cursors, storage overflow partial event retention, active-job capacity and terminal expiry.
- Commands/results: `npx vitest run backend/test/in-memory-run-store.test.ts` — 1 file / 6 tests passed; `npm run lint` and `npm run typecheck` — passed. Formatting applied to changed files; build deferred to M4 gate.
- No external requests; volatile in-memory state is expected to clear on process restart.
- Changed files: `backend/src/services/in-memory-run-store.ts`, `backend/test/in-memory-run-store.test.ts`.
- Next: T15 — lifecycle manager, cancellation, provider selection and authoritative event publication.

### T15 — Implement search manager and lifecycle (complete, 2026-12-19)

- Added a manager that validates required inputs, chooses the fixture provider by default or a contact-validated live provider, creates an opaque owner-bound job, enforces one active live run, launches the existing DFS, applies runtime limits and writes each actual event into the store before publishing it. Failed event persistence stops the DFS as incomplete. It supports idempotent owner-checked cancellation and bounded active subscribers; terminal results are committed through the store and late updates cannot mutate them.
- Extended the DFS event callback with a storage refusal signal so it stops promptly and reports a partial incomplete run instead of continuing after evidence cannot be retained.
- Tests cover default fixture path/events/counters, invalid input before allocation, live-disabled behavior, single-live-run guard, owner-checked/idempotent cancellation, subscriber bounds and storage-overflow incomplete behavior. Existing 5,000-node DFS acceptance test still passes.
- Commands/results: `npx vitest run backend/test/search-manager.test.ts backend/test/in-memory-run-store.test.ts backend/test/dfs.test.ts` — 3 files / 31 tests passed; `npm run lint` and `npm run typecheck` — passed. Formatting applied; build deferred to G4.
- No live calls. The default configuration remains disabled without the project email.
- Changed files: `backend/src/services/search-manager.ts`, `backend/src/services/in-memory-run-store.ts`, `backend/src/algorithms/dfs.ts`, `backend/test/search-manager.test.ts`, `backend/test/in-memory-run-store.test.ts`, `backend/test/dfs.test.ts`.
- Next: T16 — documented REST lifecycle and bounded inspection endpoints with anonymous session ownership and same-origin checks.

### T16 — Implement validated REST API (complete, 2026-12-19)

- Added runtime schemas for the start request, opaque UUID job IDs and bounded page queries. Implemented session initialization, POST start/cancel, GET summary/tree/options/history/path endpoints and structured errors. Reads are owner-bound and return only stored bounded pages; a verified path is separate from the tree and path-unavailable is explicit.
- Added signed, HttpOnly, SameSite=Strict in-memory local session cookies with one-hour expiry and bounded session count. Mutations require a matching `Origin`, local Host and non-cross-site fetch metadata. JSON request bodies cap at 8 KB. The API has no arbitrary URL-fetch route and binds to localhost by default.
- Supertest coverage verifies fixture lifecycle/paged results, cookie flags, cross-session isolation, cross-origin and missing-Origin rejections, validation, invalid/unknown/expired IDs, path-unavailable behavior, page limits, malformed/oversized bodies and cancellation with retained partial history.
- Commands/results: `npx vitest run backend/test/run-api.test.ts` — 1 file / 6 tests passed; `npm run lint` and `npm run typecheck` — passed. Build deferred to G4.
- No live calls. The browser must first GET `/api/session`, then use same-origin requests; a real project contact is still required before selecting live mode.
- Changed files: `shared/src/index.ts`, `backend/src/services/in-memory-run-store.ts`, `backend/src/services/search-manager.ts`, `backend/src/services/local-session-manager.ts`, `backend/src/routes/run-routes.ts`, `backend/src/app.ts`, `backend/test/run-api.test.ts`.
- Next: T17 — SSE IDs/replay, bounded subscriber handling and terminal synchronization.

### T17 — Implement reliable SSE stream (complete, 2026-12-19)

- Implemented session-owned SSE subscriptions with a summary snapshot, ordered event IDs, `Last-Event-ID` replay, gap/future-ID sync hints, terminal closure, heartbeat, disconnect cleanup and bounded per-client frames/bytes. Large event frames return a history sync hint; they do not cancel or alter the traversal.
- Commands/results: `npx prettier --check backend/test/sse.test.ts` and `npx eslint backend/test/sse.test.ts` — passed; `npm run typecheck` — passed; `npx vitest run backend/test/sse.test.ts backend/test/run-api.test.ts backend/test/search-manager.test.ts` — 3 files / 15 tests passed. An initial `npx tsc -b` invocation was inapplicable because this workspace has no root tsconfig; the configured workspace typecheck passed.
- Deterministic tests cover ordered replay and terminal closure, oversized replay sync, oversized event sync without cancellation, malformed replay IDs and session isolation. No live calls.
- Changed files: `backend/src/routes/run-routes.ts`, `backend/src/services/in-memory-run-store.ts`, `backend/src/services/search-manager.ts`, `backend/test/sse.test.ts`.
- Next: T18 — fixture-backed REST/SSE end-to-end verification and G4.

### T18 — Verify backend end-to-end with fixtures (complete, 2026-12-19)

- Expanded the fixture-backed REST lifecycle test to verify stored tree child counts, paged options/history, actual `branch_returned` evidence, the exact observed path label and SSE terminal/progress events. Added REST/SSE coverage for partial incomplete retrieval failure and asserted the article-budget terminal state. Existing REST cancellation test verifies retained partial history.
- Added backend usage instructions to README: session cookie and same-origin requirements, run/results endpoints, SSE replay, cancellation, fixture provider default, and live configuration gate/limits. Live requests stayed disabled; no project contact has been provided.
- **G4 review passed.** Commands/results: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` — 13 files / 85 tests passed; `npm run build` — frontend, backend and shared builds passed. The HTTP integration tests used local sockets; tests made no external network calls.
- Changed files: `backend/test/run-api.test.ts`, `README.md`, `docs/TASKS.md`, `docs/MEMORY.md`.
- Module 2 ends here. T19+ is not authorized. The owner authorized pushing Module 2 to the connected GitHub repository; review staged changes and push without force.

### T19–T22 — Implement Module 3 frontend vertical slice (complete, 2026-12-19)

- Added the working React/Vite UI using Tailwind CSS and React Flow. The initially empty, required source/destination fields and bounded article budget gate Start; Search Again retains values. The frontend explicitly selects the fixture provider because live access remains disabled.
- Connected same-origin session, REST lifecycle, EventSource progress/replay, sequence-based bounded history catch-up, cancellation, and authoritative run metrics. Updated the local Vite proxy to forward the API Origin/Host expected by backend same-origin checks. Added a sequence-window history API query for replay recovery without invalidating cursors as events append.
- Added the 100-node canvas window, ordered accessible article list, node/option inspector with bounded option paging, traversal/backtrack history and terminal-state summaries. Added the separate vertical exact route with recorded labels/URLs/context, click count and bounded path paging, including zero-click and unavailable-path states.
- Updated README setup/usage instructions and added browser integration coverage for URL/budget validation, a fixture-backed route with actual labels, retained form values, zero-click and budget-limited results. API tests cover sequence-based history and SSE query resume.
- Commands/results: `npm run format:check`, `npm run lint`, `npm run typecheck` — passed; `npm test` — 13 files / 85 tests passed; `npm run test:e2e` — 3 browser tests passed; `npm run build` — frontend, backend and shared builds passed. Build reports the existing Zod annotation notes and a frontend bundle-size warning; no build failure. Local HTTP/browser checks used loopback sockets. No live Wikipedia requests.
- Changed files: `frontend/package.json`, `frontend/src/main.tsx`, `frontend/src/style.css`, `frontend/vite.config.ts`, `package-lock.json`, `backend/src/routes/run-routes.ts`, `backend/test/run-api.test.ts`, `backend/test/sse.test.ts`, `tests/e2e/smoke.spec.ts`, `README.md`, `docs/TASKS.md`, `docs/MEMORY.md`.
- **G5 passed 2026-12-19.** The complete fixture-backed frontend/backend flow was demonstrated by Playwright. T23 is next; stop here pending authorization for Module 4.

### T23–T26 — Complete Module 4 visual experience (complete, 2026-12-19)

- Applied adaptive light/dark semantic tokens across controls, nodes, statuses and React Flow defaults. Selected, found, exhausted and failed states retain readable text and distinct labels; theme changes preserve the selected article. Reduced-motion disables animated transitions and automatic follow movement.
- Refined the bounded React Flow canvas with responsive fitting, focus controls, pan/zoom, manual-pan protection, a smaller desktop minimap hidden on narrow screens, and a keyboard-operable recorded article list. The inspector now selects the visible root when no traversal-progress event exists, so its recorded options load; the fixture's two observed options display as two instead of zero. The separate exact path remains a distinct vertical result and highlights only the discovered route.
- Mapped recorded backend entry, option and return events into temporary visual cues. Automated checks confirm entry, true child-to-parent return, exact-route highlighting, option counts, dark/light contrast pairs, responsive layout, keyboard selection, and reduced-motion behavior. No DFS algorithm code changed.
- Enabled an explicit Live Wikipedia selection through the existing backend provider. The backend reads the ignored root `.env` in dev/start commands, exposes live enablement and validated limits through `/api/health`, and uses those same validated live operational limits for the job and DFS instead of provisional values. The owner-supplied contact is configured only in ignored `.env`; it is not included in tracked files or this log. `.env.example` remains live-disabled.
- Actual live smoke: from the UI, selected Live Wikipedia and searched `https://en.wikipedia.org/wiki/Film` to `https://en.wikipedia.org/wiki/Marvel_Comics` with article budget 1. Both canonical articles resolved; Film content parsed with 456 observed options. The run truthfully ended `limit_reached` after 1 unique visit, 1 option examined and 4 actual network requests (0 cache hits, ~4.0 seconds); it did not claim a route. The reported safeguards were 100 requests maximum/run, 1,000 ms minimum spacing, one active live run, one in-flight request, 15 s/request, 180 s/run, and 5 MB/response. No retries were needed. This is a small provider smoke, not a route verification or bulk crawl.
- Commands/results: final `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (14 files / 87 tests), `npm run test:e2e` (4 browser tests), `npm run build`, and `git diff --check` — all passed after the final changes. The build emitted existing Zod annotation notices and a frontend bundle warning (529.89 kB minified; threshold 500 kB), but exited successfully.
- Changed files in this module: `frontend/src/main.tsx`, `frontend/src/style.css`, `frontend/src/traversal-visual-state.ts`, `frontend/test/traversal-visual-state.test.ts`, `tests/e2e/smoke.spec.ts`, `backend/src/app.ts`, `backend/src/services/search-manager.ts`, `backend/package.json`, `backend/test/health.test.ts`, `README.md`, `docs/TASKS.md`, `docs/MEMORY.md`.
- **G6 passed 2026-12-19.** At that review, M7 stress, P0 acceptance and local-release checks remained pending; the owner later authorized T27–T30 and G7 passed on 2026-12-20.

### T27–T30 — Complete final verification and local release (complete, 2026-12-20)

- Fixed a verified bounded-layout defect: the React Flow view recursively positioned every loaded node before truncating to its 100-node window. `frontend/src/tree-layout.ts` now lays out only the first 100 reachable recorded nodes with iterative postorder; sibling order and depth are preserved. A generated 100,000-node input laid out its 100-node window in 37 ms without recursion overflow.
- Added final deterministic acceptance coverage (`backend/test/dfs-stress.test.ts`, `frontend/test/tree-layout.test.ts`) for the 100,000-node chain, exact ordered path evidence, cancellation, 10,000 outgoing options, paging and storage ceiling. The full DFS reached the final target with 100,000 unique visits, depth 99,999, 99,999 clicks and 300,000 events in 2,255 ms on the measured run; process RSS rose 448.7 MiB. The broad fixture stored 3,106,769 bytes and served a 200-item page. Cancellation returned 251 visits, `cancelled`, and no path. These stress cases made no live requests.
- Added production serving in `backend/src/app.ts`: Express serves the Vite build, assets and SPA routes alongside the existing same-origin API. Added root `npm start`, a configurable Vite API proxy target for isolated browser tests, an isolated delayed `SlowSource` fixture API and browser cancellation coverage. No DFS algorithm or live-provider code was changed.
- Full verification: final `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` — passed (16 files / 93 tests); `npm run test:e2e` — passed (5 journeys); `npm run build` and `git diff --check` — passed. E2E covers form gating, strict fixture result, backtracking history, actual path evidence, theme/contrast/reduced motion, mobile Fit visible, zero-click, budget limit and cancelled partial tree. The mobile resize journey passed 8 consecutive repetitions. A later rerun exposed that the fast entry animation could end before an assertion and the mobile graph needed the existing Fit visible control after resize; E2E now checks retained backend visit history and uses that fit control. Traversal cues remain covered by event-mapping tests. API/DFS suites additionally cover exhausted/incomplete/invalid input, SSE replay and ownership. Initial unprivileged Supertest run was blocked by sandbox `EPERM` on loopback; the authorized local-socket rerun passed. An early cancellation test version delayed the shared fixture and failed unrelated E2E journeys; delay was isolated to `SlowSource`, then the full suite passed.
- Production verification: built Express served the app and a fixture-backed 3-article exact path in Chromium at one same-origin URL. A temporary copy without `.env` passed `npm ci`, `npm run build`, and a same-origin Chromium fixture search; `/api/health` reported `liveEnabled: false`. Clean `npm ci` reported 5 dependency advisories.
- Live check after current Wikimedia API/access review, using the production UI and existing configured contact/limits: `Earth` → `Planet Earth (disambiguation)` returned `found` with 2 visits, 1 observed click, 693 source options, 4 actual API requests, 0 cache hits and 4,249 ms. The exact recorded link label was `Planet Earth (disambiguation)` and its href was `https://en.wikipedia.org/wiki/Planet_Earth_(disambiguation)`. `Film` → `Marvel Comics`, article budget 1, returned `limit_reached` with 1 visit, 1 link examined, 456 options, 4 actual API requests, 0 cache hits and 4,041 ms; it did not claim a route. Each acceptance run used the app caps: 100 requests, one second minimum serial interval, one active live run, 15 seconds per request, 180 seconds total and 5 MB response cap. A separate one-visit Earth→Mars probe exposed the first recorded Earth option used to choose the successful small route. No large live crawl or policy bypass occurred.
- Current dependency review (`npm audit --json`): 4 moderate findings arise through Cheerio selectors from `css-what` parsing/serialization advisories, plus 1 low Windows development-server `esbuild` advisory; 0 high/critical. The application uses fixed selectors rather than user-controlled selectors or selector serialization, and local release serving uses Express. npm's offered Cheerio remediation downgrades to major version 0.22.0; no compatibility-breaking downgrade was made. Recheck before Windows dev use or parser/toolchain upgrades. Build also reports two Zod annotation notices and a final 530.45 kB minified JS bundle (165.86 kB gzip) over the 500 kB Vite warning; no unnecessary splitting or dependency refactor was done.
- Changed files: `frontend/src/tree-layout.ts`, `frontend/src/main.tsx`, `frontend/test/tree-layout.test.ts`, `frontend/vite.config.ts`, `backend/src/app.ts`, `backend/test/health.test.ts`, `backend/test/dfs-stress.test.ts`, `tests/e2e/server.ts`, `tests/e2e/smoke.spec.ts`, `playwright.config.ts`, root `package.json`, `README.md`, `docs/TASKS.md` and `docs/MEMORY.md`.
- **G7 passed 2026-12-20.** All applicable local MVP acceptance gates are complete. Limits and advisories remain disclosed above; no public deployment or high-volume live crawl is claimed.

### Post-release performance and partial-result follow-up (owner-authorized, 2026-12-20)

- Profiled the live provider across resolution, parsing, scheduler wait, network time and semantic cache hits. The slow path was one-title-at-a-time resolution under the global one-second serial pacing. Resolution timing overlaps with the API wait and network timing; the UI labels these fields and explains the overlap.
- Added batches capped at 50 MediaWiki titles (the documented ordinary query maximum), while keeping DFS's original option cursor, sequential entry order and first-discovery rule. Added bounded identity and extracted-link caches that share through the scheduler between provider instances. Existing operational settings did not change.
- Controlled 50-sibling comparison: both paths visited the same 51 articles in the same order; the single-title baseline made 101 requests and accumulated 100,000 ms scheduler wait, while batched resolution made 52 requests and accumulated 51,000 ms scheduler wait.
- Fixed partial tree persistence: `node_entered`, `options_extracted` and actual `branch_returned` events now update a bounded partial node map, served by paged tree reads until the full result is saved. Cancelled/incomplete runs preserve the nodes, options and actual return history. The terminal UI reports `terminalReason`; request timeout and run timeout text include their limit. No synthetic backtrack is counted when timeout/cancellation discards the unfinished stack; `maximumDepth` stays intact and `currentDepth` is null.
- Small live samples (same existing User-Agent, serial scheduler and request caps): `Earth` → `Planet Earth (disambiguation)` was `found`, with 2 visits, 1 observed click, 3 requests, 1 identity cache hit and 3,577 ms elapsed (940 ms resolution, 301 ms parsing, 587 ms waiting, 2,661 ms network). The prior same-route release smoke took 4,249 ms and 4 requests; live latency varied, so this is an observed sample rather than a guarantee. `Film` → `Marvel Comics` at budget 1 was `limit_reached`, 1 visit, 1 examined link, 3 requests and 5,073 ms elapsed (1,107 ms resolution, 170 ms parsing, 886 ms waiting, 4,006 ms network); it claimed no route. No large live crawl was made.
- Checks after the final code change: `npm run format:check` passed; `npm run lint` passed; `npm run typecheck` passed for frontend/backend/shared; `npm test` passed (16 files / 102 tests); `npm run test:e2e` passed (5 journeys, including cancelled partial tree); `npm run build` passed (532.35 kB minified JS chunk warning and existing Zod annotation notices); `git diff --check` passed. Focused provider/resolver/scheduler/DFS/store/manager suites also passed (6 files / 65 tests).
- Fast Search is not implemented. Proposed as a separate, explicit destination-aware DFS with a maximum depth: candidate ranking would reorder observed links, so it could return a different first route than strict DFS; the depth cutoff could miss a route found by deeper strict DFS. Requires separate owner authorization and acceptance criteria.
- Changed files: backend DFS/provider/resolver/scheduler/store/search-manager; their corresponding provider/algorithm/store/manager tests; shared contracts; frontend terminal profile/reason display; E2E cancellation assertion. `docs/TASKS.md` records the controlled/live measures and proposal. README was not changed because this follow-up did not change startup or existing product usage instructions.
- Next action: review the verified changes and Fast Search proposal with the owner. Do not implement the alternate traversal mode without separate authorization.

### Post-release Live Wikipedia-only provider follow-up (owner-authorized, complete, 2026-12-20)

- Removed the source radio group and fixture-specific instructional text from the frontend. Live configuration status and request safeguards remain visible, and Start is disabled when live access is unavailable. Existing source/destination inputs and responsive layout remain intact.
- Tightened the shared start-request schema to default `provider` to `live` and reject fixture/unknown provider values. SearchManager no longer has a fixture selection or default fixture provider; its default factory constructs MediaWikiProvider. Tests inject FixtureProvider through a dedicated test helper.
- Added tests for omitted selection using the live provider factory, explicit fixture rejection at the shared/API boundary, and the absence of provider radios/Fixture Demo in Playwright. A browser test also confirms Start is disabled when live access is unavailable. Existing fixture-backed DFS/API/SSE/stress tests remain deterministic.
- Preserved request caps, pacing, timeouts, retries, cancellation, article budget, event streaming, traversal order, React Flow and exact route behavior. No live Wikipedia request was made, and the ignored `.env` was not edited.
- Commands/results: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (16 files / 103 tests), `npm run test:e2e` (6 journeys), `npm run build`, and `git diff --check` — passed. Build reports the existing Zod annotation notices and a 531.85 kB minified chunk warning. The initial unprivileged focused API/SSE run was blocked by loopback `listen EPERM`; the escalated focused rerun passed (5 files / 27 tests).
- No commit or push. No implementation task IDs were added or changed.

### Module 1 — performance analysis and isolated Kiwix POC (complete, 2026-12-21)

- Workspace check: the requested `performance-optimization` branch was already active and clean at start. It shared the same base commit as `main`; work stayed on `performance-optimization`. `.env` was not edited or printed. No commit or push occurred.
- Current performance analysis: title identity resolution batches at most 50 references; identity and extracted-observation caches are bounded and shared by scheduler, and the HTTP response cache is bounded. The process-wide runtime scheduler remains serial, with one live run, 100 requests/run, 1,000 ms minimum interval, 15,000 ms request timeout, 180,000 ms run cap and 5 MB response cap. Repeated identity/content reads can use bounded cache hits. The 50-sibling controlled fixture comparison remains 101→52 API requests with the same visit order. The strict iterative DFS and frontend/SSE behavior were not changed; the existing 100,000-fixture and bounded-window measurements are retained in README and `docs/PERFORMANCE.md`.
- Data setup: created `~/WikiPathData/{zim,database,metadata}` outside the repository. The official `wikipedia_en_computer_nopic_2026-12.zim` measured 686,145,859 bytes (654 MiB / 686.15 MB). Full SHA-256 matched the official Kiwix metalink. The native macOS arm64 `kiwix-tools` 3.8.1 bundle was extracted under the same external directory. Free space changed from 49 GiB to 48 GiB, retaining more than the required 25 GiB. Docker was installed but not running; it was not started. The native Kiwix server listened at `127.0.0.1:8179` and was stopped after the benchmark.
- Added `backend/src/providers/kiwix-prototype-provider.ts`, a local-only, loopback-constrained article reader that follows same-origin redirects, handles missing pages/timeouts/cancellation/response limits, uses the shared ordered Cheerio extractor, keeps actual local hrefs and does not invent page IDs or per-article revision IDs. Added a five-title-capped benchmark script at `backend/scripts/kiwix-prototype-benchmark.ts`. Added an optional `resolveArticleLink` adapter to the shared extractor; default live extraction continues to use its existing Wikipedia URL behavior. No runtime wiring, shared public contract, DFS, API, SSE or frontend was changed.
- Final bounded live/local benchmark: `npm --workspace backend run poc:kiwix:benchmark` for Computer, Computer science and Artificial intelligence. First-read live wall time averaged 3,081 ms / median 3,002 ms, with 2 API requests/article, 2,376 ms average network time, 209 ms average parsing, 516 ms average resolution and 486 ms average scheduler wait. First-read Kiwix time averaged 217 ms / median 226 ms, with 23 ms average retrieval and 194 ms average parsing. Observed median first-read ratio was 13.3×. Repeated live reads averaged 0.72 ms / median 0.78 ms, with 2 cache hits/article and 0 requests. Repeated Kiwix reads averaged 196 ms / median 194 ms and made one local HTTP request/article. The first Kiwix benchmark read was not guaranteed cold at the macOS filesystem-cache level.
- The three sampled titles/canonical titles matched. Eligible ordered link results did not: Live/Kiwix counts were Computer 757/504, Computer science 355/196 and Artificial intelligence 853/218. The ordered title+label prefix matched for 1, 0 and 0 entries; Kiwix-only normalized title/label evidence was 0 in all three. Live and Kiwix returned no revision IDs for these samples, so revision equivalence is unknown. This proves the sampled ZIM HTML is not presently equivalent to the live ordered-link evidence and does not support connecting it to exact DFS.
- The final run used six actual Wikipedia requests. One preliminary three-article run before a namespace-filter correction used six more requests; its timings are excluded from the report. Total live API traffic during Module 1 was 12 requests, all through a one-at-a-time scheduler using the existing 100-request cap, 1-second pacing, timeout and run limits. No article-budget increase, parallelism or retry bypass was used.
- Verification: `npx vitest run backend/test/kiwix-prototype-provider.test.ts backend/test/article-link-extractor.test.ts` — 2 files / 11 tests passed; `npm run format:check`, `npm run lint`, `npm run typecheck` passed; first `npm test` attempt was denied local sockets (`listen EPERM`, 13 failures/96 passes), then escalated rerun passed 17 files / 109 tests; `npm run test:e2e` passed 6 journeys; `npm run build` passed (531.85 kB minified chunk warning and existing Zod annotation notices); `git diff --check` passed.
- Changed tracked files: `backend/package.json`, `backend/scripts/kiwix-prototype-benchmark.ts`, `backend/src/providers/kiwix-prototype-provider.ts`, `backend/src/services/article-link-extractor.ts`, `backend/test/kiwix-prototype-provider.test.ts`, `README.md`, `docs/PERFORMANCE.md`, `docs/TASKS.md`, `docs/MEMORY.md`. No external ZIM or native binary is inside the repository.
- **Stop after Module 1.** Await owner authorization before Module 2 or SQLite.

### T01 — Initialize the workspace and toolchain (complete, 2026-12-19)

- Added root npm workspace and frontend, backend and shared package manifests; generated `package-lock.json` (no Git repository is present, so no commit was made).
- Added strict shared TypeScript base, React/Vite frontend scaffold, Express localhost API scaffold, Vite same-origin `/api` proxy, `.gitignore`, `.env.example` and setup README.
- Exact direct versions pinned in manifests: Node `>=24 <25`, npm `>=11 <12`, TypeScript `5.9.3`, React/React DOM `19.3.1`, Vite `7.3.8`, Express `5.1.0`, Zod `4.6.7`, npm workspaces.
- Commands and observed results:
  - `npm install` — passed; generated lockfile. Install reports one low-severity transitive `esbuild` advisory affecting Windows dev-server use (`<0.28.1`); no high/critical findings remained after compatible dependency updates.
  - `npm ls --depth=0` — passed before final version alignment; `npm ls vite zod vitest concurrently --depth=0` — passed after alignment and showed one Vite `7.3.8` version.
  - `npm run dev` — frontend and backend both started on `127.0.0.1` (`5173` and `3001`).
  - `curl -fsS http://127.0.0.1:3001/api/health` — returned `{"status":"ok"}`.
  - `curl -fsS http://127.0.0.1:5173/` — returned the Vite-served HTML page.
- A first build attempt exposed duplicate Vite versions (7.2.2 and 7.3.8); corrected frontend pins and regenerated lockfile. Re-run build under T02 after quality configuration is in place.
- The default sandbox disallows local socket binds; server smoke was run with approved escalated local execution. No external Wikipedia requests occurred.
- Changed files: root `package.json`, `package-lock.json`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc.json`, `.gitignore`, `.env.example`, `README.md`; package manifests and TS configs under `frontend/`, `backend/`, `shared/`; frontend `index.html`, Vite config, `src/main.tsx`, `src/style.css`; backend `src/server.ts`.
- Next: T02. Keep API loopback-only; Module 1 authorization does not authorize live provider requests.

### T02 — Establish strict code quality and test infrastructure (complete, 2026-12-19)

- Added strict TypeScript workspace checks, ESLint flat config, Prettier formatting/check, Vitest, Supertest health-route coverage, Playwright Chromium config and a browser smoke test. Added a fixture directory and explicit synthetic-fixture note.
- Commands and observed results:
  - `npm run format:check` — passed.
  - `npm run lint` — passed.
  - `npm run typecheck` — passed for frontend, backend and shared packages.
  - `npm test` — passed, 1 test file / 1 test.
  - `npm run build` — passed for frontend, backend and shared packages; Vite produced the frontend bundle.
  - `npm run test:e2e:install` — installed Playwright Chromium.
  - `npm run test:e2e` — passed, 1 browser smoke test.
- Supertest and Playwright require local sockets; these checks were run with approved escalated local execution. The Playwright config uses a local Vite web server, not a public endpoint.
- Initial checks found and fixed two setup issues before acceptance: shared package had no initial TypeScript input, and Vitest was collecting Playwright specs. A minimal shared module and explicit e2e exclusion resolved them.
- Current `npm audit` result after security-fixed compatible updates: one low-severity transitive `esbuild` advisory limited to dev-server usage on Windows; no high or critical findings. The project is running on macOS; keep this issue visible and reassess on future toolchain updates.
- Changed files: root quality configs and scripts, `backend/src/app.ts`, `backend/test/health.test.ts`, `tests/e2e/smoke.spec.ts`, `tests/fixtures/README.md`, `.prettierignore`.
- Next: T03 — define shared schemas, types and configurable budget/operational settings. G1 remains open.

### T03 — Define shared domain contracts and settings (complete, 2026-12-19)

- Added Zod runtime schemas and inferred types for required source/target inputs and article budgets, identities, nodes, ordered link options, extraction states, metrics, traversal events, job/terminal states, exact path/unavailable path, paged payloads and API errors.
- Added budget constants (1–100,000, default 1,000). Operational safety settings are explicitly marked provisional and live access remains disabled; no policy validation or live-use approval is implied.
- Added schema boundary tests for required inputs, default/max budget, invalid numeric bounds, provisional live-disabled settings, discriminated event validation, nullable option count and path click count.
- Changed files: `shared/src/index.ts`, `shared/test/contracts.test.ts`.
- Commands and observed results: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (2 files / 6 tests) and `npm run build` — all passed.
- G1 passed: local workspace, quality checks, shared contracts and reproducible setup are in place. T04 is next; work remains bounded by the owner’s T01–T08 authorization.

### T04 — Define GraphProvider and FixtureProvider (complete, 2026-12-19)

- Added provider contracts independent of React/Express and a deterministic FixtureProvider with canonical IDs, title/URL aliases, ordered outgoing options, explicit fixture provenance, classified provider errors, optional delays and AbortSignal-aware waits.
- Added a small synthetic graph with two source branches, a dead-end branch and a target branch; fixtures preserve insertion order and reject option order/source mismatches rather than sorting.
- Added tests for alias identity, exact option order and labels, missing-page versus temporary retrieval classification, and cancellation during delayed fixture retrieval.
- Commands and observed results: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (3 files / 10 tests) and `npm run build` — all passed.
- No network provider or live Wikipedia access was added. Next: T05 iterative DFS.
- Changed files: `backend/src/providers/graph-provider.ts`, `backend/src/providers/fixture-provider.ts`, `backend/src/providers/fixtures.ts`, `backend/test/fixture-provider.test.ts`.

### T05 — Implement strict iterative DFS (complete, 2026-12-19)

- Added an explicit stack-frame DFS using canonical page IDs, first-visit parent/incoming-option evidence and observed option order. Traversal stops immediately at first target entry and never sorts or target-prioritizes options.
- Added test coverage for a longer first route before a shorter alternative, later direct target link, directed cycle, source-equals-target with zero expansion and target on the final allowed visit.
- Commands and observed results: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (4 files / 15 tests) and `npm run build` — all passed.
- DFS remains provider-driven and fixture-only; no network calls. Next: T06 lifecycle and honest terminal behavior.
- Changed files: `backend/src/algorithms/dfs.ts`, `backend/test/dfs.test.ts`.

### T06 — Implement honest terminal states and lifecycle hooks (complete, 2026-12-19)

- Added terminal handling for found, limit reached, search exhausted, incomplete, cancelled and invalid input. Runtime caps return incomplete with retained partial records; failed fetch/parse data never becomes an exhausted branch. Target-on-final-visit is already covered and remains successful.
- Added AbortSignal propagation through provider waits and DFS boundaries, periodic event-loop yielding, positive yield-interval/duration validation and immutable terminal commit behavior. Ancestor/current node statuses now distinguish the active branch.
- Added deterministic tests for exhausted, limit-reached, failed retrieval, pre-aborted run, cancellation during provider wait and runtime cap outcomes.
- Commands and observed results: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (4 files / 21 tests) and `npm run build` — all passed.
- No live calls. Next: T07 evidence model and path verification.
- Changed files: `backend/src/algorithms/dfs.ts`, `backend/test/dfs.test.ts`.

### T07 — Record exploration and reconstruct exact path (complete, 2026-12-19)

- Added retained first-visit nodes/parent links, ordered outgoing options and statuses, nullable/partial extraction counts, visit order, monotonic traversal events, normal and failed branch returns, and distinct counters for visits, extracted/examined options, backtracks, failures, provider request/cache metadata and path clicks.
- Path reconstruction follows recorded incoming option IDs and validates each parent/child transition against the observed option target/status. It preserves the observed label, original href, safe URL, context, canonical destination and redirect chain. A non-Found result has no navigation path.
- Added evidence tests for five observed options versus two tree children, partial extraction, exact label/href/context/redirect path, separate request/visit/option metrics, ordered return history and a path without abandoned branches/backtracking.
- Provider operations now return explicit request/cache metadata; FixtureProvider reports zero network requests and zero cache hits.
- Commands and observed results: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (4 files / 26 tests) and `npm run build` — all passed.
- No live requests. Next: T08 acceptance review.
- Changed files: `backend/src/providers/graph-provider.ts`, `backend/src/providers/fixture-provider.ts`, `backend/src/algorithms/dfs.ts`, `backend/test/fixture-provider.test.ts`, `backend/test/dfs.test.ts`.

### T08 — Complete deterministic DFS acceptance suite (complete, 2026-12-19)

- Expanded the deterministic suite across all algorithm-level scenarios in PRD §10: zero-click, direct target, strict ordering, longer first route, later direct target, cycles/duplicate canonical IDs, redirect aliases, exact observed click evidence, separate option/child counts, backtracking history, final-budget target, limit, exhaustive search, incomplete fetch/partial extraction, cancellation, resource cap, invalid source/destination and committed terminal state.
- Added a 5,000-article deep-chain preflight proving the iterative implementation completes without recursive call-stack traversal. The full 100,000-node fixture remains assigned to M7/T28.
- Commands and observed results: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (4 files / 29 tests) and `npm run build` — all passed.
- G2 demonstration command: `node --import tsx --input-type=module -e "...runDepthFirstSearch(new FixtureProvider(backtrackingFixture), ...)"` — actual output: Found; visits `[1,2,4,3,5]`; normal returns `4→2`, `2→1`; exact path is Source → Second branch → Destination with 2 clicks. The abandoned first branch is excluded from the click path. Fixture output is synthetic and not a live Wikipedia route.
- G2 passed 2026-12-19. T01–T08 are complete. Stop here: T09 and subsequent provider/network work require the owner's instruction to begin the next module. No Wikipedia network request was made.
- Changed files: `backend/test/dfs.test.ts`, root `AGENTS.md`, `docs/TASKS.md`, `docs/MEMORY.md`.

## Decisions and constraints

- Keep the approved fixture-first algorithm sequence and the existing module boundaries.
- No public deployment or persistent run history. The optional persistent article cache is separately owner-authorized in Module 2; Live Wikipedia still requires safe contact configuration and the validated serial request safeguards. Kiwix remains isolated from runtime DFS.
- The only known dependency audit item after T01 is the low Windows-specific transitive esbuild advisory noted above; reassess after T02 dependency changes.

### Post-release Module 2 — persistent SQLite article cache (complete, 2026-12-21)

- Owner authorization supersedes the Module 1 historical stop note above. The authorized scope is persistent Live Wikipedia article/redirect/complete-link-observation caching only. Kiwix stays disconnected; DFS, strict link order, API safeguards, cancellation, SSE, frontend and in-memory run history remain outside this change. Existing `.env` contents were preserved; only the requested live enablement and operator contact were configured locally.
- Selected Node 24's built-in `node:sqlite` `DatabaseSync` to avoid a native npm dependency. The default external database is `~/WikiPathData/database/graph.sqlite`; config supports `WIKIPATH_ARTICLE_CACHE_DB_PATH`, `WIKIPATH_ARTICLE_CACHE_MAX_BYTES` (default 1 GiB) and `WIKIPATH_ARTICLE_CACHE_TTL_MS` (default 24 hours). Writes stop at budget or if they would leave less than 25 GiB free. SQLite sidecars are ignored by Git.
- Added source-scoped `cache_metadata`, `articles`, `article_observations`, `article_links` and `redirects` tables, transactionally persisted complete link observations, TTL/version invalidation, redirect alias lookup, storage stats and safe close. Cache hits retain the response's original scheduler retrieval time and report `providerKind: cached`; partial extraction is never cached as complete. Provider cache failures fall through without changing traversal results or network counts.
- Ran the successful three-article benchmark for `Computer`, `Computer science` and `Artificial intelligence` against a fresh external database. Cold retrieval averaged 4,844.890 ms / median 4,921.036 ms per article and made 6 API requests. A fresh Node backend-provider worker read the persisted SQLite cache in 5.625 / 4.329 ms with 6 hits, zero misses and zero requests. Repeating in that same worker read memory in 0.712 / 0.778 ms, again with 6 hits, zero misses and zero requests. Average speedup versus cold was 861.36× for SQLite and 6,803.56× for memory; each warm pass reduced API requests by 100%. The successful benchmark script took 15,044 ms total, and its SQLite file measured 630,784 bytes with 3 articles, 3 complete observations and 1,965 ordered links.
- The benchmark verified that cached and uncached deterministic DFS signatures were identical over the same fixture observations: visit sequence `[1, 2, 4, 3, 5]`, two normal backtracks, identical ordered options and exact path evidence. The separate live-observation provider integration test also confirms persisted reads use zero network requests. A preliminary reporter attempt retrieved its sample but crashed serializing the DFS path; its request count was not captured and its results are excluded. Its separate database and the successful-run database were preserved; the existing application `graph.sqlite` was not opened or changed. The benchmark process boundary clears provider memory, but this provider-level benchmark does not measure Express HTTP overhead or a full server shutdown/start.
- Current Wikimedia API etiquette and API Usage Guidelines were reviewed. The successful run used the existing serial scheduler and its pacing, `maxlag`, timeout, retry, request and response protections. The operator contact is configured in ignored local `.env`, which was preserved and is not tracked. No protection was bypassed.
- Final verification after the benchmark-script correction: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (18 files / 121 tests), `npm run test:e2e` (6 journeys), `npm run build` and `git diff --check` passed. The loopback API and Playwright tests required local socket permission. Build output retains Zod annotation notices and the 531.85 kB Vite chunk warning.
- Changed files so far: `AGENTS.md`, `README.md`, `.gitignore`, `.env.example`, `backend/package.json`, `backend/src/app.ts`, `backend/src/providers/mediawiki-provider.ts`, `backend/src/server.ts`, `backend/src/services/search-manager.ts`, `backend/src/services/sqlite-article-cache.ts`, `backend/src/services/wikipedia-config.ts`, `backend/src/services/wikipedia-request-scheduler.ts`, `backend/test/sqlite-article-cache.test.ts`, `backend/test/wikipedia-config.test.ts`, `backend/test/wikipedia-request-scheduler.test.ts`, `backend/scripts/article-cache-benchmark.ts`, `docs/ARCHITECTURE.md`, `docs/MEMORY.md`, `docs/PERFORMANCE.md`, `docs/TASKS.md`. Existing Module 1 edits remain preserved.
- Module 2 acceptance is complete. Stop for owner review and approval before Module 3. Do not commit or push without separate authorization. Node 24's `node:sqlite` Stability 1.1 — Active Development status and the provider-level benchmark boundary are the documented limitations.
