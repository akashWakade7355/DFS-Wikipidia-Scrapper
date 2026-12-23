# WikiPath — Coding Agent Instructions

**Version:** 2.1 (UI Module 5 complete)
**Scope:** Entire WikiPath repository.
**Current phase:** UI Modules 1–5 are complete on `ui-ux-improvements`. Stop for owner review. Preserve the current worktree; do not commit, push or merge without separate approval.

This is the entry point for anyone implementing WikiPath, including AI coding agents. It defines how to discover requirements, select work, verify changes, and carry context forward. Detailed specifications belong to the documents below. Do not treat this file as permission to begin development.

## 1. Required reading before editing

From the WikiPath project root, read these files in this order:

| File | Purpose |
|---|---|
| [docs/PRD.md](docs/PRD.md) | Product requirements, user stories, scope and acceptance criteria |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Technical stack, implementation boundaries, data contracts, provider behavior and safety constraints |
| [docs/DESIGN.md](docs/DESIGN.md) | UI/UX, adaptive theme, layouts, tree/path presentation, accessibility and animation |
| [docs/RULES.md](docs/RULES.md) | Mandatory coding, security, testing and change-control rules |
| [docs/TASKS.md](docs/TASKS.md) | Approved milestones, dependencies, implementation tasks and acceptance gates |
| [docs/MEMORY.md](docs/MEMORY.md) | Current handoff, decisions, verified history, blockers and next action |

Read the current files, not an older conversation or a stale summary. The approved initial baselines are PRD v1.2 and all five other documents v1.0; subsequent owner-approved edits may supersede these versions.

The PRD determines product scope; ARCHITECTURE determines technical contracts and approach; DESIGN determines experience; RULES governs implementation and quality; TASKS governs sequence and completion; MEMORY records factual state and approved decisions. This entry point reinforces those documents rather than replacing them. Resolve apparent conflicts by inspecting the relevant documents; do not silently override an approved requirement. If a material conflict remains, pause affected work, explain it to the owner and obtain clarification. Revise affected baselines only with approval. Never interpret a less restrictive project instruction as permission to bypass applicable security, data-access or platform requirements.

## 2. Authorization and startup

For the original planning state (historical):

- All seven planning documents are now approved. Verify that their current revisions remain available and consistent in the agreed implementation workspace.
- Confirm the actual implementation workspace and preserve existing owner changes.
- Obtain separate explicit owner authorization to start application development.
- Record authorization and complete the G0 planning-readiness gate in TASKS and MEMORY before scaffolding, installing dependencies, writing application code or making live Wikipedia calls.

Finalizing planning documents, asking for a plan or opening this repository is not authorization to code. Until G0 passes, perform documentation/planning work only. Once authorized, inspect the real repository and the current TASKS/MEMORY state; resume the next approved task, starting with T01 for a fresh implementation. Do not rely on an assumed prior commit or unverified progress.

## 3. Non-negotiable product requirements

Build the local-first WikiPath MVP: an educational English Wikipedia directed-graph explorer whose sole traversal algorithm is deterministic Guided DFS. Candidate links are relevance-ranked from locally available metadata; ties retain original hyperlink order. Both source and destination article URLs are mandatory, start empty on cold load, and require an explicit Start action. The approved article budget is 1–100,000 distinct visits (default 1,000); separate operational limits govern real requests.

The MVP must provide all three:
- **Live search progress:** real current article, visit/depth/backtrack metrics, actual events and safe cancellation.
- **DFS Exploration Tree:** post-run canonical first-visit branches with observed outgoing option counts, inspectable alternatives, statuses and actual ordered return history. Partial recorded results remain inspectable for commenced non-Found runs.
- **Exact Navigation Path:** if Found, a separate vertical source-to-destination list with each actual observed hyperlink label, safe URL, next article and available context/redirect evidence. The displayed route excludes abandoned branches and backtracking.

No source-only mode, BFS, all-path enumeration, account system, required database, export or public deployment in P0. Do not add these without a separately approved scope change. Film → Marvel Comics is a later small-budget live example, not a default submission or a verified route.

### Algorithm invariants

Implement iterative TypeScript DFS with explicit stack frames, canonical page-ID visited set, first-visit parent/incoming-option records and one active branch at a time. Keep original option records/order indexes unchanged and traverse separate candidate indexes by deterministic relevance rank, then original position for ties. Do not use BFS, parallelize branches or claim a shortest path. Stop on the first canonical target visit; target on the final allowed visit succeeds. If source equals target after resolution, return one unique article and zero clicks without expansion.

Return the first actual route DFS discovers, never claim it is shortest or unique. Use observed link evidence; no invented routes, visits or counts. Count path clicks as route articles minus one. Keep visits, options examined/extracted, tree children, normal backtracks, failure returns and actual network requests distinct. A return to a parent is DFS state restoration, not proof of a reverse Wikipedia link.

Use the terminal states defined in PRD and ARCHITECTURE. Limit reached means not found within N articles, not globally unreachable. A failed fetch is not an exhausted branch. Report incomplete, cancelled and invalid input truthfully; only Found returns a successful path. A committed terminal result cannot be changed by late callbacks.

## 4. Implementation boundaries

Use the approved stack: React/Vite/TypeScript and Tailwind CSS frontend; React Flow for visualization; Node.js/Express/TypeScript backend; shared runtime-validated contracts; npm workspaces; MediaWiki Action API with Cheerio; bounded in-memory state; REST plus SSE. Lock compatible dependency versions when T01 is authorized. Do not claim any dependency, package script, file or test exists before inspection.

Expected organization (create as needed through approved tasks):

- `docs/` — the six planning documents
- `frontend/` — UI, hooks, services and presentation
- `backend/` — algorithms, providers, services, stores, routes and server
- `shared/` — types, schemas and constants
- `tests/` — deterministic fixtures, unit, integration and end-to-end tests
- root `AGENTS.md`, README, workspace configuration, lockfile and sample environment configuration

The backend owns traversal, run lifecycle, truthful metrics and event records. The GraphProvider abstraction owns graph retrieval. Runtime retrieval follows memory → source-aware SQLite → local Kiwix when configured → protected Live Wikipedia fallback. Keep Live and Kiwix observations source/snapshot isolated. FixtureProvider may be injected by automated tests to drive Guided DFS and its results must be explicitly labelled. Do not expose fixture selection through the frontend or public API. The frontend renders authoritative data and never implements a second crawler or DFS. Keep job management, stores, routes, UI and domain logic separate.

## 5. Responsible retrieval, security and bounded resources

Read ARCHITECTURE §§4, 6, 7, 10 and RULES §§4, 6–7 before provider/API work.

- Validate both inputs on the server. Allow only the approved HTTPS English Wikipedia article input format; resolve the main-namespace canonical page identities. Build requests only to the fixed, read-only MediaWiki Action API endpoint, not arbitrary user-supplied URLs.
- Process rendered article-content links in DOM order; retain original href/label/context and available revision/retrieval evidence. Apply the approved exclusions and first-occurrence deduplication. Avoid treating unresolved links as confirmed visits or uninspected counts as zero. Never execute or inject retrieved HTML.
- All live requests, including validation, resolution and retries, use one global scheduler, one active live run and at most one in-flight Wikimedia request. Apply validated pacing, contact-identifying User-Agent, cache, bounded retry/backoff, cancellation, response size, request/time/resource caps and current access policies. Never evade throttling or treat an article budget as permission for rapid network requests. Illustrative limits in ARCHITECTURE require verification during T13, not blind adoption. Use the full 100,000-node scale in deterministic fixtures, not mandatory live traffic.
- Enforce same-origin and session/job ownership protections as specified. Validate safe click URLs and escape retrieved labels. No open proxies, unapproved redirects, exposed secrets, unnecessary personal data or public deployment.
- Preserve bounded run evidence, immutable terminal states and coherent SSE sequence/snapshot/replay behavior. A slow/reconnecting client must not invent events or cause unbounded buffering. Use bounded pages/windows instead of sending/rendering the full graph. Stop safely as incomplete before active evidence would be discarded.
- Validate current Wikimedia access/attribution requirements and safe configuration before live testing. If blocked, report the blocker and keep unsafe live access disabled.

## 6. UI rules

Follow the current DESIGN baseline: dark-default/light theme without resetting active run state; top-down React Flow exploration tree and separate full-width vertical path. The permanent inspector, article list and history panel are absent. Selecting a loaded node opens the full-screen article inspector, which uses only the existing recorded node and paged options APIs, traps focus, closes with Escape, and restores the prior canvas viewport and trigger focus. Preserve option order, Guided score evidence and provenance. The tree loads bounded pages of 200, reports unloaded records and exposes the complete tree through progressive paging; viewport-aware rendering keeps only visible article nodes mounted. Article search covers loaded records and destination navigation progressively loads the actual target. Exact path records remain separately paged; canvas highlighting uses only loaded nodes and their recorded option IDs. Guided DFS is the only algorithm; do not show a traversal selector or accept obsolete Strict DFS requests.

Animate genuine backend events, in correct order; a return cue must not create a reverse hyperlink. Coalesce visual updates for performance without losing authoritative history; do not artificially slow DFS for animation or simulate visits during waits. Respect reduced-motion, manual selection/panning, keyboard focus, accessible alternatives, contrast and responsive layout. No fake progress; runtime article and link provenance must identify the actual Kiwix snapshot or Live observation, while internal test fixtures remain truthfully labelled.

## 7. Required work loop

For each authorized task:

1. **Orient.** Read required documents, inspect actual source and status, identify next task ID, dependencies and acceptance criteria. If resuming, verify the last recorded safe state.
2. **Plan.** State a brief approach and affected files. Work on one coherent approved task at a time. No unnecessary refactors, speculative abstractions, unapproved features or unrelated edits.
3. **Implement.** Follow strict TypeScript, ESLint and Prettier; preserve module boundaries, explicit contracts, meaningful names and clear error handling. Add or update tests alongside changes. Keep settings central, no secrets or hardcoded machine-specific paths. Preserve owner work.
4. **Verify.** Run applicable actual checks and tests, inspect real behavior and diff. Fix failures; never suppress checks or weaken tests to achieve a pass. Use actual provider contract/fixture events, not hardcoded demo output.
5. **Record.** Only after acceptance is verified, mark the task complete in TASKS. Update MEMORY after each verified task before starting the next, including task ID, changed files, commands and observed results, blockers/limitations, decisions and next action. If interrupted or blocked, record the verified safe state immediately; leave incomplete task unchecked.
6. **Report.** Summarize work, evidence, remaining issues and next approved task. At each milestone gate, demonstrate actual functionality when appropriate, present test evidence and blockers to the owner, and complete the milestone review before proceeding. Never continue past a failed gate or unresolved material change.

### Approval boundaries

Routine implementation decisions within an authorized milestone and approved design/architecture may proceed without separate approval. Ask before a material change to requirements, architecture, storage, external access/safety policy, UI design, task sequence, or deployment scope. Do not make destructive Git/filesystem changes, buy services or publish the crawler without express permission. Do not commit or push on behalf of the owner unless authorized. If blocked, state the exact problem and decision needed rather than guessing.

## 8. Testing and completion

Continuous testing is mandatory. Implement the actual npm lint, formatting, typecheck, test and build scripts during foundation tasks. Discover their exact names from the current workspace rather than guessing they exist. Use approved Vitest, deterministic fixture graphs, Supertest and Playwright; run applicable checks for each task.

Required acceptance includes:
- Strict link order, multiple routes with a longer first path, later direct target link, source equals target, target at final visit, cycles and redirect aliases.
- Actual option counts versus visited children, exact evidence/label/href, backtracking, unknown/partial extraction and truthful terminal states.
- Required inputs and safe endpoint construction, bounded provider behavior, cancellation, single-job/ownership guards, SSE reconnect, paged reads and expiration.
- Both primary results and actual live progress, adaptive theme, responsive viewport, keyboard access and reduced-motion behavior.
- Deterministic 100,000-node stress fixture (including deep chain and broad/bounded cases), plus compliant small live smoke test after current access and configuration review. Record real measured results; no requirement for a specific live outcome or large live crawl.

A task is done only when its applicable acceptance criteria and checks are verified, change review is complete, and TASKS/MEMORY are updated. If any required check cannot run, report it as unrun and leave required acceptance incomplete. A screenshot, a mock route or compiled code alone is not acceptance evidence. All full P0 criteria in PRD §10 and DESIGN §12 must pass for local release. Do not call a blocked prototype finished.

## 9. Session handoff and current starting point

TASKS is the progress source of truth; MEMORY is the evidence/context record. Before handing off to another agent or session, refresh MEMORY's current snapshot, preserve decision IDs and chronological factual logs, note any unrun tests, blockers and the exact next task. Do not record secrets or unverified assumptions as facts. Read existing project state rather than relying on a model's conversational memory.

The initial planning and authorization note above is historical. Current status is in TASKS and MEMORY: T01–T30, G1–G7, performance Modules 1–5, final integration and post-release UI Modules 1–5 are complete. The final UI Module 5 changes are uncommitted on `ui-ux-improvements`, and the owner requested a review checkpoint. Preserve the existing ZIM and `.env`. Do not commit, push or merge without separate owner approval.

## 10. Finalization

The original version 1.0 planning instructions were approved on 2026-12-19; that planning-only status is historical. The owner later authorized T01–T30, performance Modules 1–5, final Git integration, and UI Modules 1–5. UI Module 4 removes Strict DFS support and makes Guided DFS the only algorithm. Current evidence and branch status are recorded in TASKS.md and MEMORY.md. No public deployment is authorized. This file does not independently authorize work beyond the owner's current instructions.
