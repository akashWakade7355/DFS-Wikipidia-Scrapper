# WikiPath — Development Rules

| Field | Value |
|---|---|
| Document | RULES.md |
| Version | 1.6 |
| Status | Approved baseline with owner-authorized performance and UI Modules 1–4 |
| Product baseline | PRD.md v1.9 |
| Architecture baseline | ARCHITECTURE.md v1.9 |
| Design baseline | DESIGN.md v1.7 |
| Applies to | All human and AI-assisted MVP development |

## 1. Purpose

These rules define how WikiPath must be built, tested and changed. The PRD defines what to build; ARCHITECTURE defines the technical approach; DESIGN defines the user experience. This file establishes enforceable development constraints. TASKS.md will define the implementation sequence; MEMORY.md will record verified decisions and progress; the root AGENTS.md will direct coding agents to these instructions.

Planning is not implementation. Do not scaffold the app, install dependencies, crawl Wikipedia or add application code until the owner explicitly authorizes development after reviewing the planning documents.

In these rules, MUST and MUST NOT denote requirements; SHOULD denotes a preferred default with justified exceptions. The workflow choices in section 13 are approved and binding for MVP development.

## 2. Product and scope rules

- MUST require two independently entered valid English Wikipedia article URLs. Both fields start empty on initial load. No search starts without explicit user action.
- MUST implement Path Finder as the only MVP mode.
- MUST use the approved TypeScript, React/Vite, Tailwind CSS, React Flow, Node/Express, MediaWiki API/Cheerio, REST/SSE and bounded in-memory architecture. Use shared runtime-validated contracts and npm workspaces.
- MUST keep the product local-first and one active live search at a time. No mandatory database, authentication service, paid API, persistent history, multiple-language support, source-only search, BFS or all-path enumeration in the MVP.
- MUST keep the two primary results distinct: DFS Exploration Tree, followed by Exact Navigation Path. Supporting live progress cannot replace either result.
- MUST NOT add features, services, libraries or architectural changes merely because they are convenient. Document materially changed requirements and seek owner approval; check affected documents for contradictions.
- Film (https://en.wikipedia.org/wiki/Film) to Marvel Comics (https://en.wikipedia.org/wiki/Marvel_Comics) is a useful example and safe-budget live smoke test, not a guaranteed successful route or automatically submitted default.

## 3. Algorithm and evidence rules

| ID | Rule |
|---|---|
| DFS-01 | Implement strict iterative DFS in TypeScript with an explicit stack of traversal frames, a canonical visited set, ordered options, and first-visit parent/incoming-option records. Do not use the JavaScript call stack for deep traversal. |
| DFS-02 | Examine eligible child references in the order encountered in article content. Fully explore the first eligible unvisited branch before trying the next. Do not sort links, use a destination heuristic, jump to a later destination-looking link, run parallel branches, or substitute BFS. |
| DFS-03 | Use resolved canonical Wikipedia page IDs to detect already visited articles and redirects. Preserve genuine incoming hyperlink evidence and aliases. Do not count a repeated reference, an unresolved option or a mere identity lookup as a new visit. |
| DFS-04 | Enter source first at depth zero and check target immediately on every entry. If source and destination resolve to the same valid article, return a zero-click Found result without expanding its outgoing options. |
| DFS-05 | When a frame exhausts its eligible options, pop it and resume the parent's next option. Distinguish ordinary backtracks from incomplete/failed-branch returns. A DFS return is not evidence of a reverse hyperlink. |
| DFS-06 | Stop at the first target visit. Return only the first-discovered route using recorded parent/option links. Never call it the shortest or only route; do not continue searching for alternatives after success. |
| DFS-07 | Respect the configured unique-article budget of 1–100,000, default 1,000 including source. A target entered as the final permitted visit succeeds. Check cancellation and operational limits throughout validation, fetching and traversal. |
| DFS-08 | Keep deterministic behavior for the same unchanged graph and option order. Make the algorithm depend on the GraphProvider contract, not UI state, network details or the fixture implementation. |
| DFS-09 | Preserve the observed option order, actual link label, original href, safe click URL and available provenance. Never fabricate edges, link labels, branches, statistics, data-source events or routes. |
| DFS-10 | Treat inspected option count and entered tree child count as different metrics. Unknown/uninspected and partial extraction counts must be labelled appropriately. |

### Terminal correctness

Use the approved states found, limit_reached, search_exhausted, incomplete, cancelled and invalid_input.

- Found: stop, verify and display the exact successful parent chain. Only Found has a successful navigation path. Source equals target has no click steps.
- Limit reached: say "Not found within N articles"; never assert that a budget proves global unreachability.
- Search exhausted: allowed only when all eligible reachable branches in the defined observed graph were conclusively explored and no unresolved failure can conceal a branch.
- Incomplete: explain the relevant provider, time, request, extraction or resource limitation. Preserve partial results. A failed fetch is not proof of a dead end.
- Cancelled: stop work, preserve coherent recorded data, and do not label the result exhaustive.
- Invalid input: explain what must be corrected or, for a provider outage, classify the search as incomplete instead of mislabelling the URL invalid.

Each run has a single committed terminal outcome. Late asynchronous results must not change it. Unique visited pages, links examined, backtracks, depth, actual network requests and path clicks must remain separately defined as in PRD and ARCHITECTURE. Path clicks equal route article count minus one; backtracks, redirects and retries are not manual clicks.

## 4. Wikipedia retrieval and responsible-access rules

### Link scope

- Fetch only the approved English Wikipedia read-only Action API endpoint. Resolve canonical input pages and redirects; obtain rendered article content and parse with Cheerio.
- Include eligible main-namespace article hyperlinks in content and eligible content tables, in original DOM order. Filter site chrome, navigation templates, external/interlanguage links, known red links, citation/reference links, non-article namespaces, same-article references and editing/account links, as specified in ARCHITECTURE.
- Deduplicate normalized options by first eligible occurrence, retaining exact link evidence. Canonical identity deduplication is separate. Do not reject every title containing a colon.
- Use article revision/retrieval time and cache metadata when available. Reuse run-scoped observations; never claim a live run is a globally frozen Wikipedia snapshot.
- Do not fetch every option to fill the visualization. Inspecting recorded tree/options/history in the UI must not trigger additional article crawling.

### Request limits

- All live requests, including input validation, identity resolution, parsing and retries, pass through a single process-wide limiter. One active live run; at most one in-flight Wikimedia request globally.
- Use a descriptive project User-Agent with operator contact, caching, timeouts, bounded retry/backoff and cancellation. Honor rate-limit responses, Retry-After, maxlag and requests to slow or stop; never evade them.
- The article budget is an algorithmic ceiling, not a network-request allowance. Enforce separate live request, time and memory caps, including all attempts and retries; display relevant limits before Start.
- ARCHITECTURE's illustrative starter settings (e.g. 100 total requests, 15-second per-request timeout, minimum one-second pacing and three-minute run cap) are proposals for validation, not permissions or guaranteed quotas. Verify current Wikimedia API access guidance, robots/access restrictions, reuse/attribution terms and infrastructure limits before live testing or deployment. Use more conservative settings if required. Record validated settings in MEMORY.
- Use deterministic fixture graphs for high-volume/deep-chain tests; do not send a 100,000-page live crawl to prove the algorithm.
- Never bypass throttling or restrictions through IP rotation, multiple workers, proxy chains or randomized identities. Abort safely when access or resource limits preclude further work.

Policy reference for implementation-time review: https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_API_Usage_Guidelines

## 5. Code quality and repository organization

- Keep strict TypeScript enabled across the frontend, backend and shared code. Prefer explicit domain models and discriminated unions for events/results; avoid untyped coercions, blanket any, unchecked assertions and suppression of compiler errors. External inputs require runtime validation.
- Preserve the approved package boundaries. The DFS algorithm must be testable without network, HTTP or UI. Provider owns retrieval; engine owns traversal; job manager owns lifecycle; API exposes validated state; components render it.
- Use clear, specific identifiers (e.g. visitedPageIds rather than data2), focused functions and small modules with a single clear responsibility. Prefer meaningful comments explaining algorithm invariants or non-obvious tradeoffs rather than restating syntax.
- Keep presentation and traversal separate. No network crawler or second path algorithm in React; no frontend-dependent imports in domain code. Share schemas/contracts rather than duplicating competing definitions.
- Centralize constants, limits, settings and error codes. No unexplained magic numbers, duplicated endpoint construction, hardcoded user paths, credentials or environment-specific URLs.
- Enforce the approved strict coding standards: TypeScript strict mode, ESLint and Prettier across the workspace, with npm scripts for lint, typecheck, test and build. Use consistent formatting and commit the lockfile. Do not suppress or disable quality checks to make a task pass. Do not introduce additional dependencies without a clear need and compatibility review.
- Handle asynchronous failures explicitly; propagate AbortSignal through provider, limiter and search lifecycle. Never swallow errors, leave unhandled rejections, or let a cancelled run update state.
- Prefer the smallest maintainable implementation satisfying current requirements. Avoid speculative abstractions or premature optimization. Test and measure before changing the approved storage or rendering approach.
- Keep README and relevant documentation current. Do not silently remove acceptance requirements to make tests pass.

## 6. Security, privacy and safe external links

- Independently validate source/destination on the server. Require HTTPS, exact en.wikipedia.org host, standard port, /wiki/ article path and valid main-namespace article identity; reject credential-bearing, arbitrary-port, lookalike, malformed or unapproved destinations. Follow ARCHITECTURE's fragment/query normalization rules.
- Construct requests to a fixed allowlisted API endpoint using encoded values, never pass raw user URLs to a fetch/open proxy. Reject unexpected redirects, bound response and request sizes, validate response shapes, and treat provider data as untrusted.
- Do not execute scraped JavaScript or render raw Wikipedia HTML. Extract necessary plain-text evidence; validate active click URLs and render escaped content. External article links opened in a new tab use safe target/rel behavior.
- Keep run identifiers opaque; enforce anonymous job ownership, appropriate same-origin protections, rate limits and cancellation authorization. Validate every mutation and inspection endpoint; do not expose raw stack traces or internal configuration.
- Bind to localhost by default. Do not publicly expose a live crawler without explicit owner approval and review of deployment resource, access, abuse, privacy and licensing controls.
- Keep secrets out of source, logs and tracked environment files. Use a documented sample configuration with placeholders. Avoid collecting unnecessary personal data or retaining full raw page HTML; retain only bounded run evidence as designed.
- Do not disable validation or safety controls to simplify tests. Report identified security or dependency issues and address material risks before release.

## 7. Real-time state, storage and resource rules

- Backend recorded state is authoritative. Serialize job mutations; assign monotonic SSE event IDs. Record complete ordered retained history and expose bounded read endpoints.
- Deduplicate replayed events, detect sequence gaps and synchronize from authoritative snapshots or paged history on reconnect. Handle disconnects without inventing progress or automatically cancelling the job.
- Keep only bounded jobs/cache/event data in memory. Enforce configurable expiry, request/body/record/byte ceilings and pagination. Do not silently evict active-run evidence or truncate a final successful path. Stop safely as incomplete if preserving evidence becomes impossible.
- Use stable ordering/cursors for tree, link options, history and path. Do not send full graphs or all links in every SSE update. Bound transport buffering so slow clients do not create unbounded memory growth or block traversal.
- Stop and clean up pending requests, waits, subscriptions and listeners when appropriate. No new visits after a terminal result.
- Use runtime checks and deterministic fixture stress tests to establish actual memory and rendering limits; do not promise live search time or unmeasured performance.

## 8. Frontend design and accessibility rules

- Follow the current DESIGN.md v1.7 baseline. Dark is the explicit default; the accessible light/dark toggle persists its choice in localStorage and does not track operating-system appearance. Theme changes preserve search state. Use shared semantic style tokens and accessible contrast.
- Display the top-down, ordered React Flow DFS tree prominently at full content width; place the separate full-width vertical navigation path below. The permanent inspector, visible article list and visible history panel remain absent. A full-screen inspector opens from visible tree nodes and uses the existing recorded node and paged options APIs; do not add a permanent side panel.
- Draw only actual first-visit child edges. Distinguish observed option counts and node statuses without inventing visits. Keep ordered backtrack records in backend history and drive only actual graph return cues. Graph-node buttons and essential controls must remain keyboard accessible with meaningful labels; the owner-approved amendment removes the article-list alternative from the current UI.
- Animate actual backend events in order: node entry, forward edge, option state, labelled DFS return, failure or final route highlight. A skipped/cycle link cannot create a duplicate node. Do not fabricate reverse links, fake waiting activity, artificially slow DFS for animation, or let animation mutate authoritative data.
- Honor reduced-motion with equivalent instant state changes. Avoid forced pan while the user is inspecting nodes. Batch visual work, preserve complete ordered event history, and use bounded graph windows and paged/virtualized lists.
- Maintain labelled mandatory URL inputs, validation, controls, truthful counters, waiting/reconnecting/expired/error states and actionable text. Graph color alone must never communicate state. Preserve keyboard focus, readable typography and responsive layout.
- Successful path shows each exact observed clickable link label and safe href, source/next article, and available context/redirect details. Never display abandoned branches or backtracking as required user clicks. If label unavailable, state that explicitly.
- After any commenced run, keep the recorded exploration available, even if cancelled/incomplete. Fixture/demo mode must be clearly labelled and cannot masquerade as live data.

## 9. Testing and quality gates

The approved verification stack is Vitest, a deterministic FixtureProvider, Supertest for backend integration and Playwright for browser tests. Continuous testing is mandatory: add or update tests and run the applicable gates for each development task as it is implemented, not only at the end. Begin DFS verification with deterministic fixtures; live smoke tests are separately bounded. Tests must be repeatable without relying on live Wikipedia.

| Test layer | Required coverage |
|---|---|
| DFS unit | Branch exploration order, backtracking, cycles, duplicate/redirect identities, root and target accounting, source equals target, first discovered route despite shorter alternative, later direct link not jumped to, final-budget target success, exhausted/limit/incomplete/cancelled states. |
| Link extraction | Ordered content links, deduplication and exact label/href, exclusions, relative URLs, red/non-article links, colon-containing valid page titles, partial/invalid HTML and redirect behavior. |
| Provider and limiter | All request types counted, cache behavior, timeouts, bounded retries/backoff and cancellation, unapproved URL/redirect rejection. Mock network responses for failure cases. |
| API/SSE | Validated ownership and input, duplicate starts, cancellation and terminal immutability, ordered events, reconnect/replay/gaps, paged inspection, expiry and error states. |
| UI and end-to-end | Mandatory two inputs, validation, live progress, actual tree/options/backtrack inspection, correct click hierarchy and link count, unsuccessful partial states, adaptive theme, responsive layout, keyboard and reduced motion. |
| Stress | 100,000-node controlled fixture (including a deep chain to demonstrate no recursive call stack overflow and a broad case to test bounded UI/state). Verify counts, path evidence, cancellation and resource behavior. |
| Small live smoke | Compliant small-budget Wikipedia test, including Film to Marvel Comics as an example. Verify truthful results and recorded link evidence; success or a specific route is not required. |

Before a task is marked complete, its applicable tests and type/lint/build gates must pass. Never mark a test passed without running it; clearly label unavailable/unrun tests, failures and limitations. Do not weaken tests or assertions to hide a defect. Full PRD §10 and DESIGN §12 acceptance criteria remain the release baseline.

Document exact commands and observed outcomes, including failures. Do not claim the application is complete solely because a screenshot looks correct or a fixture path was rendered.

## 10. AI coding agent workflow

1. Read the root AGENTS.md, current PRD, ARCHITECTURE, DESIGN, RULES, TASKS and MEMORY before changing the project. If a required document is missing or contradictory, report the issue rather than guessing.
2. Identify the next approved task and its acceptance criteria. Inspect the existing repository and relevant files before editing.
3. State a short implementation plan and affected areas. Work on one coherent approved task or milestone at a time; avoid unrequested refactors. Routine implementation decisions inside the approved scope do not need repeated approval. Verify each task and its gates before moving on.
4. Follow approved interfaces and scope. Resolve routine implementation details using existing conventions; ask the owner before a material architectural, product, security-policy or UX change.
5. Implement the task, add/update tests, run applicable checks and inspect the actual result. Do not replace real functionality with hardcoded demo values.
6. Review the diff for unrelated changes, dead code, secrets, unbounded work and missing error paths. Preserve owner work; do not overwrite unrelated edits.
7. Update TASKS only when acceptance is verified. Update MEMORY with meaningful decisions, changed files, commands/results, open defects and next steps. Do not record speculative implementation as completed.
8. Summarize what changed, what was verified, what remains, and any deviations. If blocked, clearly describe the blocker and the decision needed.

Do not run irreversible cleanup, destructive Git operations, public deployments or unapproved external purchases/services. Plan changes to shared baselines with owner approval first. Keep commits focused if Git is initialized; do not commit or push on the owner's behalf unless authorized.

## 11. Definition of done

A task is done only when its approved acceptance criteria are satisfied, code is consistent with the documented baselines, applicable tests and checks are verified, errors/resource limits are handled, and its completion is recorded. A task with unrun required tests or a known blocking issue remains incomplete.

The MVP is ready for owner review only when:
- Both inputs are required, Guided DFS is correct, and all terminal states are truthful.
- The branching exploration tree, recorded options and backtrack history remain correct in backend/API evidence, and the separate exact navigation hierarchy satisfies its acceptance criteria. Apply the current owner-approved visibility amendment to the tree, inspector and history UI.
- Real SSE progress, cancellation, memory limits, source handling, accessible adaptive design and responsive behavior are verified.
- The deterministic 100,000-node fixture test and permitted small live smoke test are documented, with no unsupported promise of live-scale success.
- Setup instructions and required environment settings are reproducible, and unresolved material defects or safety issues are disclosed.

## 12. Documentation and change control

| File | Authority |
|---|---|
| PRD.md | Product scope, requirements, user stories, success and acceptance criteria |
| ARCHITECTURE.md | Technical choices, data flow, contracts and operational approach |
| DESIGN.md | Layout, visual states, interactions, motion and accessibility |
| RULES.md | Implementation constraints, agent workflow and quality gates |
| TASKS.md | Approved work sequence, acceptance and completion status |
| MEMORY.md | Verified project history, decisions, blockers and progress |
| AGENTS.md | Repository-level agent entry point and instructions to consult the other files |

The current approved baselines control their respective domains. Rules must support rather than change them. If documents conflict, stop work on the affected area, explain the conflict and seek owner clarification; update impacted documents before implementing a material change. If safety or access policy requires a tighter constraint, stop unsafe work and document the required adjustment before resuming.

Never treat chat suggestions, placeholder examples, fixture output or unverified assumptions as approved product changes. Keep document versions and decisions current. Store necessary planning context, not private data or credentials, in MEMORY.

## 13. Approved workflow decisions

The project owner explicitly approved strict coding standards, continuous testing and milestone-based agent autonomy. These decisions concern coding discipline only; all previously approved product, architecture and design constraints remain binding.

| Decision | Approved baseline |
|---|---|
| Coding quality | Strict TypeScript + ESLint + Prettier; focused modules, consistent formatting and enforced quality checks |
| Testing workflow | Continuous testing: test each task as it is built, with deterministic DFS fixtures first and applicable quality gates before marking completion |
| Agent autonomy | Milestone-based: develop one approved task at a time, verify before moving on, and ask owner approval for material changes; routine implementation decisions can proceed inside approved scope |

This is the approved development rules baseline, with the Module 4 amendment below. Retain all remaining drafted rules as the baseline. Carry these decisions into TASKS.md and AGENTS.md, and record material changes and verification outcomes in MEMORY.md. Any further change to these approved rules requires project owner approval and updates to the affected documentation.

## 14. Performance Module 4 implementation rules

- Guided DFS MUST be the sole supported traversal algorithm. Do not expose a mode selector or `TraversalMode` type. The request contract MUST reject the obsolete `traversalMode` field, including `"strict"`, instead of stripping it or silently defaulting.
- Guided DFS MUST remain iterative, stack-based depth-first search with canonical visited tracking, one active branch, cycle handling and actual backtracking. It MUST NOT use BFS, A*, bidirectional search or shortest-path logic.
- Relevance scoring MUST use only locally available observed metadata. It MUST be deterministic, preserve original hyperlink indices, retain every valid candidate and provide a stable tie-break by original hyperlink order.
- A score MUST NOT establish canonical identity, visitation, an edge or a path. Normal provider and canonical identity checks remain authoritative.
- Search results MUST preserve exact observed hyperlink evidence and source/snapshot provenance. Guided exploration order is separate from DOM order.
- Do not raise or bypass Wikimedia caps, pacing, serialization, cancellation or timeout controls to meet benchmark targets. Do not download another dataset without owner approval.
- Tests MUST prove candidate priority, determinism, backtracking, cycles, misleading scores, unreachable destinations, exact path, source provenance and explicit rejection of obsolete Strict requests. Frontend tests MUST verify that no selector remains.

## 15. Owner-approved Module 5 completion rules

Module 5 final verification followed the existing evidence and safety rules without relaxing them. Its live sample used canonical article identities, matching cold caches, a 100-article traversal budget, an eight-request-per-run cap and the existing serial Wikimedia scheduler. A terminal incomplete or limit-reached result is not an unreachable claim. A Found path is accepted only after each transition is checked against its recorded option, original hyperlink evidence and source observation provenance. Automated reliability tests remain deterministic; live results are documented as a bounded snapshot, not a universal guarantee. The owner later authorized and completed the main-branch fast-forward. Public deployment remains separately approval-gated.

## 16. Owner-approved Module 1 interface rules

- Keep the React Flow canvas full-width and responsively taller. Preserve the exact path, search controls, metrics, theme, minimap, pan/zoom/fit/focus controls and follow-current behavior.
- Remove the visible permanent inspector, expandable article list and traversal/backtracking history panel. Keep selection state, inspector option retrieval/rendering logic, source/snapshot evidence, event processing, backend tree/options/history APIs and backtracking records unchanged.
- Graph nodes and essential controls remain keyboard accessible and labelled. Do not add the Module 3 full-screen inspector or Module 2 node/edge/layout changes until separately authorized.
- Update the UI tests and project docs to distinguish hidden presentation from retained backend evidence. Test without live Wikipedia requests where fixtures suffice.

## 17. Owner-approved UI Module 2 rules

- Preserve the exact approved oval-node, dashed smooth Bézier edge, hierarchical tree design. Do not introduce alternate graph designs or restore the inspector, article list, or history panel.
- Keep live visit and recorded return animations event-driven. Clearly distinguish source, destination, current, visited, failed, and backtracked articles with text and visual cues. Respect reduced-motion settings.
- Dark mode is the default. Theme selection must be explicitly labelled, persisted in localStorage, independent of OS theme changes, and applied to all React Flow elements without resetting a run.
- Preserve the existing 100-node display cap, exact path, stats, controls, follow-current behavior, accessibility, and responsive layout. Do not modify DFS algorithms, providers, caches, database, API contracts, or shared types.
- Use deterministic local fixtures for unit/integration and Playwright coverage in both themes. Keep E2E frontend/API ports isolated from other local app processes; do not allow an existing server to turn fixture tests into live searches.
- Measure and report bounded large-tree layout behavior without changing the display cap. Update current documentation only after commands and outcomes have been observed. Do not commit or push without owner authorization.

## 18. Owner-approved UI Module 3 rules

- Open one full-screen modal inspector from any visible node by pointer or native keyboard activation. Keep the tree/search mounted; do not add a permanent side panel or alter the 100-node display window.
- Use existing backend tree and paged option records only. Do not add endpoints, shared contracts, providers, external Wikipedia requests, traversal changes or fabricated article, option, score, relationship or provenance evidence.
- Preserve option extraction order. Search and visited/not-visited filters must search all recorded option pages when needed; distinguish actual backend status from the plain-language visited indicator. Guided score/rationale appears only when present in the recorded option.
- Provide canonical article identity, depth/status, parent/recorded children, observed-link and visited-child counts, provenance/snapshot and explicit Open on Wikipedia action. State when a relationship is outside the loaded tree window or extraction data is unavailable.
- Move focus into the modal, contain Tab/Shift+Tab, close with Escape or a named control, inert the underlying application, restore the original viewport/zoom and focus on close, and preserve live run state and option query/filter/page during updates. Support current light/dark themes and responsive layouts.
- Test modal focus, exact viewport restoration, data accuracy, option pagination/search/filter, active traversal, both themes and error/empty/loading states with deterministic fixtures. Use isolated dedicated web/API ports and disable reuse of pre-existing servers.

## 19. Owner-approved UI Module 4 implementation rules

- Guided DFS MUST be the only traversal algorithm in the frontend, backend, shared request/job contracts and runtime configuration. Do not silently accept obsolete Strict requests. Preserve existing traversal mechanics and provider safeguards.
- Keep candidate scoring deterministic and local. Keep the provider option array and DOM indexes unchanged; use separate ranked indexes and original-order tie-breaking. Preserve all candidates, score evidence, link order and canonical identity checks.
- Preserve the finalized node/edge geometry, canvas cap, themes and inspector. Active-node, traversal-edge, backtrack, destination and successful-path cues MUST be driven by recorded traversal/path data and honor reduced motion.
- Highlight successful route edges only when the actual `NavigationPath` step's `from`, `optionId` and `next` match the observed tree edge. Do not infer path edges from ancestry. Keep non-path branches visible, and identify path articles outside the first 100 canvas nodes.
- Keep tests fixture-backed and ports isolated. Verify mode-field rejection, guided priority/ties, DFS/backtracking/cycles/budgets/cancellation, exact path, visual states, both themes and inspector behavior during an active run. Do not make live Wikipedia calls for deterministic coverage.
- At the UI Module 4 checkpoint, defer UI Module 5 until separately authorized. That stop was later superseded by the owner approval recorded in §20. No commit, push, merge, dataset download, provider/cache/database change or API-protection change is authorized by that earlier milestone.

## 20. Owner-approved UI Module 5 rules

- The fixed first-100-node window is removed. Read the existing paged tree API in bounded 200-node increments, disclose loaded versus total tree records, and keep further pages accessible through explicit navigation. Do not pass beyond available recorded evidence or report unloaded nodes as visible.
- Use viewport-aware React Flow rendering; do not mount every loaded article component at once. Keep assigned positions stable across page appends, preserve connected observed parent-child edges, and keep the established oval/Bézier design and exact path truthfulness.
- The separate exact path must stay fully accessible even when longer than 100 articles. A destination-navigation action may load saved tree pages and center the canonical target only when that recorded node exists; it may not fabricate a path edge.
- Keep inspector queries bounded and abort obsolete reads. Use only same-origin saved options, preserve original order and recorded Guided evidence, and never request external Wikipedia data while inspecting.
- Keep all store limits and request protections. Any storage-accounting optimization must preserve exact byte accounting, existing capacity/finalization reserves, and regression coverage.
- Measure local fixture behavior repeatedly and identify the environment, timing scope and noise/peak-memory limitations. Do not claim a speed or memory improvement from incomparable measurements. Do not increase Vite's chunk threshold to suppress a warning.
- Run the full formatting, Markdown, lint, typecheck, unit/integration, E2E, performance fixture, build and diff checks. Do not commit, push or merge without separate owner authorization.
