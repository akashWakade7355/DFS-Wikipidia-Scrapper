# WikiPath — Product Requirements Document (PRD)

| Field | Value |
|---|---|
| Project | WikiPath — Wikipedia Graph Explorer |
| Document | PRD.md |
| Version | 1.9 |
| Status | Performance Modules 1–5 and UI Modules 1–4 complete; local-only readiness |
| Project owner | The student building WikiPath |
| Primary algorithm | Depth-First Search (DFS) |
| Initial test | Film → Marvel Comics |

> This document defines **what** WikiPath must do and **why**. Technical implementation, visual specifications, coding rules, task sequencing and development memory belong in the other project documents.

## 1. Product overview

WikiPath is an educational web application that treats Wikipedia as a directed graph. Every eligible article is a vertex, and every eligible hyperlink from one article to another is a directed edge. Instead of manually clicking through Wikipedia, a student supplies **both a source article and a destination article**. WikiPath extracts hyperlinks and applies deterministic Guided DFS to discover a route. Guided DFS uses a stack, visited identities and backtracking, and provides the two primary result views: the DFS exploration tree and exact navigation hierarchy.

Runtime retrieval uses the configured source-aware provider pipeline, with protected Live English Wikipedia fallback. Kiwix is available when its local dataset is configured, and its observations remain separate from Live data. The UI has no source/provider selector and fixture providers remain internal to deterministic automated tests.

The product is inspired by Satya sir's classroom assignment:
- Starting with a Wikipedia page, follow its first eligible unvisited hyperlink, continue deeper, then backtrack when no eligible unvisited link remains.
- The original classroom assignment also describes exploring at least 1,000 unique articles without a target. That source-only exercise is recorded for a possible post-MVP extension; it is **not** a mode in the MVP.
- Given a starting and ending article, find a linked route within a maximum budget of 10^5 (100,000) unique articles.
- Automate article retrieval and link extraction; do not require a person to perform the clicks manually.

Guided DFS is the only supported traversal algorithm. It ranks observed eligible candidates by local relevance evidence, preserves the original link records and uses original hyperlink order to break score ties. It explores one branch at a time, retains low-scoring candidates for later exploration, and must not invent routes or silently substitute BFS or another search algorithm. It does not guarantee a shortest path.

## 2. Problem, audience and goals

### Problem
Graph traversal is often taught using static diagrams and small examples. Students may understand the pseudocode without seeing how DFS handles a large, real, cyclic graph.

### Primary audience
DSA students, especially beginners learning graph adjacency lists, DFS, stacks, cycles, backtracking and reachability. Instructors may use the app for demonstrations.

### Product goals
1. Turn a real Wikipedia link network into a practical DFS learning experience.
2. Automatically discover a valid path between articles when DFS reaches the destination within its search budget.
3. Clearly distinguish path length, unique articles visited and traversal events.
4. Make DFS observable through an inspectable post-search branching tree showing the actual explored branches, alternative outgoing link options, and backtracking.
5. Provide an exact, human-followable source-to-destination navigation hierarchy, using observed hyperlink labels and URLs.
6. Support the 100,000-article search ceiling responsibly, with a safe configurable live-test budget and without promising that a live crawl can achieve the ceiling.

### MVP user stories

Each story describes a user need already within the approved P0 scope. The linked functional requirements and Section 10 provide its acceptance criteria.

| Story | User story | Related requirements |
|---|---|---|
| US-01 | As a DSA student, I want to enter both a source and destination Wikipedia article URL and receive clear validation, so that I can define the exact search I want to run. | FR-01, FR-02 |
| US-02 | As a student learning DFS, I want WikiPath to follow the actual article links in order, descend through the first unvisited option, and avoid cycles, so that I can experience genuine graph traversal on Wikipedia. | FR-03, FR-04, FR-05, FR-06 |
| US-03 | As a student, I want to see live progress, the current article, unique visits, depth, and the active search state, so that I understand what the application is doing while it searches. | FR-09, FR-12 |
| US-04 | As a student, I want to inspect a branching DFS exploration tree after the run, with each article's observed link options and their exploration status, so that I can understand how one webpage can lead to multiple others. | FR-03, FR-06, FR-12 |
| US-05 | As a student studying backtracking, I want to see which branch was exhausted and the actual ordered return events, so that I can understand when and why DFS returns to a previous page. | FR-05, FR-09, FR-12 |
| US-06 | As a user seeking a destination article, I want the exact ordered hyperlink hierarchy from source to the destination, with the link label and URL for every transition, so that I can manually reproduce the found route on Wikipedia. | FR-07, FR-08 |
| US-07 | As a user whose source and destination may have several routes, I want Guided DFS to return the first route it discovers under its deterministic relevance ranking and distinguish it from a shortest path, so that I do not mistake one valid route for the optimal or only route. | FR-05, FR-07, FR-08, FR-11 |
| US-08 | As a student, I want the click count on the found path to be displayed separately from the number of articles explored and backtracks, so that I can understand the difference between the discovered route length and search effort. | FR-08, FR-09, FR-11 |
| US-09 | As a user, I want to configure a safe search budget, cancel long searches, and inspect partial results with a truthful final status, so that I retain control and do not confuse an interrupted or limited search with an impossible destination. | FR-07, FR-09, FR-10, FR-11, FR-12 |
| US-10 | As a DSA instructor, I want the live traversal and post-search tree to accurately reflect observed edges, DFS order and backtracking, so that I can use the application to demonstrate DFS correctness rather than a fabricated animation. | FR-03, FR-05, FR-06, FR-08, FR-09, FR-12 |

### Non-goals
- General-purpose web crawler or search engine.
- A shortest-path guarantee for DFS.
- Arbitrary websites or external link traversal.
- User accounts, payments, advertisements, or social networking.
- Storing the entire Wikipedia article corpus in the first release.
- Reproducing Wikipedia's website interface.
- A source-only search or Exploration Mode in the MVP; both source and destination are required for every MVP search.

## 3. Release scope and priorities

**P0 — MVP: source-to-destination visual Path Finder only.** Both source and destination English Wikipedia URLs must be explicitly provided and validated before a search can start. Run real DFS with live progress; after the iteration ends, always retain an inspectable DFS exploration tree and, if found, display the exact ordered source-to-destination hyperlink hierarchy. These two independent result views are the primary deliverables. A text-only prototype, a final-path-only graph, or a source-only exploration mode does not satisfy MVP acceptance.

**P1 — Optional post-MVP extensions.** The original source-only 1,000-article exploration exercise, richer graph interaction, in-session pause/resume, and an exportable traversal log may be considered only after the MVP is accepted and the owner approves expanding scope. None is required for the MVP.

**P2 — Future enhancements (not required for the original DFS assignment).** BFS shortest-path mode, DFS/BFS comparisons, offline or indexed Wikipedia graph datasets for larger searches, persistent history, multi-language support and advanced analysis. A compliant offline/indexed data source may be brought forward if it is necessary to support a 100,000-page demonstration.

The architecture document will decide technologies and data-provider design; this PRD deliberately does not prescribe a specific frontend library or database.

## 4. User journeys

### 4.1 Path Finder (P0)
1. Open WikiPath directly to the Path Finder; no mode selector or source-only option in the MVP.
2. Explicitly enter both the source URL and destination URL in separate required fields. Initial inputs are empty; examples may appear as hints or placeholders, not submitted defaults. Start is unavailable until both values are present and valid.
3. Select an article budget between 1 and 100,000 (safe initial default: 1,000).
4. Click **Start search**. Validate both inputs and resolve article identity.
5. Observe the supporting live progress view: current article, newly visited articles, active path, depth, backtracking and any data-source delays.
6. Stop the search at any time. The interface remains responsive while a job is running.
7. Receive a clear final status. Inspect the **DFS Exploration Tree** to see the source, actually visited child branches, outgoing link options/counts, skipped or unvisited alternatives, exhausted branches and backtracking. This tree remains available after any commenced run stops, including partial runs.
8. If the destination was found, inspect the separate **Exact Navigation Path**: source → intermediate articles → destination, in the actual click order, with the actual link text to click on each preceding article, destination URL, and redirect information if applicable. If not found, show an explicit no-path-found message, never an invented route.
9. Start a new search without losing clarity about the previous result.

First live test inputs:
- Start: https://en.wikipedia.org/wiki/Film
- Target: https://en.wikipedia.org/wiki/Marvel_Comics

No specific route, click count or successful outcome is guaranteed for this pair under a fixed DFS order or budget. Results depend on the available graph and link order.

### 4.2 Primary result view A — DFS Exploration Tree (MVP)

The owner's second reference sketch shows a branching hierarchy: one page leads to many options; each option can lead to more pages. The result must represent the actual run, not just its successful route.

- Root = source article. Each newly visited canonical article appears once as an actual tree node under the article from which DFS first entered it. Siblings follow the observed link/visit order.
- On an article whose outgoing links were extracted, show the count of distinct eligible outgoing link options observed at that time and the number/status of options considered, visited as children, skipped as already visited/cycle references, or not yet explored. Expose the actual available options by inspecting/expanding the article (with pagination or collapsed groups as appropriate). Unvisited options must be clearly identified as link references rather than confirmed visits.
- Distinguish an exhausted/backtracked branch, a previously visited/cycle edge, an unexplored option, a failed retrieval, the source and the destination. Keep the recorded traversal order and ordered backtrack events with their from/to articles available for inspection so that the user can see which branch DFS left and returned to; a static tree by itself cannot establish the timing of backtracking. Backtrack arrows/events must not imply a reverse hyperlink.
- Keep the successful path highlighted within the tree if found; do not hide failed or exhausted branches merely because they are not part of that path. Preserve partial results if the run stops, hits its limit, is cancelled or fails after starting. At minimum, the completed tree remains available in the current result session; retaining searches across reloads or sessions is not required in the MVP.
- Show the total observed option count, not just the handful of visible children. A page whose links were not extracted (including a destination that terminates DFS immediately) must show “not inspected” or “unknown”, not zero options. If extraction is incomplete, label the count as partial. Do not claim to have fetched unvisited pages.
- Long or wide trees must support inspecting all recorded branches and link options through bounded rendering, such as expanding/collapsing branches and paginating node options. The initial view need not draw tens of thousands of nodes simultaneously. Exact layout, orientation, interactions and styling will be chosen in DESIGN.md.

The DFS tree is a tree of first visits, not the full directed Wikipedia graph. Cycles and repeated links may be represented as references or a separate edge indicator rather than duplicate visited nodes. All child edges and references derive from observed data.

### 4.3 Primary result view B — Exact Navigation Path (MVP)

The owner's first reference sketch shows a simple consecutive link hierarchy: Link 1 → Link 2 → Link 3 → ... → Destination. This view must be separate from the branching exploration tree.

- Display only the successful source-to-destination route in its original order as a clear linear hierarchy, beginning with the source and ending with the destination.
- For each transition, show the current article, **the exact visible hyperlink text or other actual clickable link label recorded on that article**, and its observed href/destination. Include the next article title and clickable article URL; when the link redirects, show the actual clicked link and resolved next article. Preserve section/context or occurrence information when available to help locate an ambiguous link. Do not generate a plausible label from the destination title.
- A user must be able to open the source on Wikipedia and follow the listed link instructions consecutively using the recorded links (subject to Wikipedia changes after the run). Do not include DFS backtracks, abandoned branches or unrelated articles in this linear view.
- Report the number of real hyperlink transitions; root is step 0 and a redirect is not an additional manual click. Show only the source (also the target) and zero clicks when source equals destination.
- If no route was discovered, explicitly show that there is no successful navigation hierarchy for this run, alongside the partial exploration tree. Never label a partial route as a source-to-destination result.

The exact found hierarchy is a valid DFS-discovered route, not a guarantee of the shortest path.

#### Multiple possible source-to-destination routes

The MVP returns **one route only: the first valid route discovered by Guided DFS** under the deterministic relevance ranking and original-position tie-break. DFS stops immediately when it first enters the canonical destination article, even if other paths exist or a shorter alternative might be available. The path is reconstructed from the actual DFS parent chain and the recorded hyperlink provenance. It must not be replaced by an unobserved, inferred or later route.

For example, consider a synthetic graph where Source has links to B (first) and C (second), B links to D, D links to E, E links to Destination, and C also links to Destination. DFS enters Source → B → D → E → Destination and returns four clicks, even though Source → C → Destination requires only two clicks. The C option remains marked as unvisited if it was not explored. This example is illustrative, not a verified Wikipedia route.

The exploration tree retains the observed branches and options, but unvisited alternatives are not proven routes to the target. The MVP must not exhaustively enumerate paths or continue searching after finding the destination. Guided relevance is only a deterministic ordering heuristic; it is not a shortest-path algorithm or proof that an article is closer to the destination. Finding shortest paths with BFS is a separate, possible post-MVP feature requiring owner approval. If graph observations and scores remain unchanged, the Guided DFS result is reproducible.

### 4.4 Post-MVP exploration concept (out of scope)

If separately approved later, a source-only 1,000-article exploration mode may report traversal order, the last newly visited article, its root-to-article path and observations. It is not an MVP screen, API workflow, acceptance criterion or prerequisite.

## 5. Functional requirements

| ID | Priority | Requirement |
|---|---|---|
| FR-01 | P0 | Require separately entered, nonempty source and destination HTTPS English Wikipedia article URLs for every MVP search; validate at the UI and backend, reject source-only requests and unsupported hosts, malformed URLs, non-article URLs and non-existent input articles with actionable messages. No source-only mode or automatic input defaults. |
| FR-02 | P0 | Resolve normalizations and redirects to canonical article identities so equivalent URLs do not inflate the visited count. Ignore URL fragments when identifying articles. |
| FR-03 | P0 | Retrieve real article data and extract eligible internal article hyperlinks in their order of appearance within rendered article content. Record original hyperlink text/label, href, resolved destination identity when available, and section/occurrence context when available; preserve the first eligible occurrence when duplicates are removed. Retain extracted option counts and extraction completeness for each inspected article. |
| FR-04 | P0 | Exclude external links, citation anchors, edit/login/history links, red links to missing pages, non-article namespaces (e.g., File, Category, Special, Talk), global navigation and same-article links. Approved content scope: eligible English Wikipedia article-to-article links in the rendered article content, including eligible links in content tables; exclude navigation templates, reference lists and site chrome. |
| FR-05 | P0 | Apply deterministic Guided DFS: score all recorded eligible outgoing links from locally available destination/title/label/context evidence, visit the highest-ranked eligible unvisited neighbor, and backtrack when no eligible unvisited neighbors remain. Break score ties by original hyperlink order. Do not use BFS, discard low-scoring candidates, or treat a score as proof of a route. |
| FR-06 | P0 | Track unique canonical articles, prevent cycles, preserve parent/path information, and avoid revisiting articles in the same search. |
| FR-07 | P0 | Stop immediately on the first visit to the canonical destination, including at the final allowed visit; return only the first actual DFS-discovered route under Guided DFS ranking and do not continue to look for alternatives. Otherwise enforce the configured unique-article limit. If start and target are the same valid article, return a zero-click path. |
| FR-08 | P0 | Reconstruct and display a separate linear Exact Navigation Path with each actual recorded hyperlink label and href, source/next article titles and clickable URLs, link context when available, and redirect relationship if applicable. Every adjacent pair must be supported by an eligible hyperlink observed during the run. Omit abandoned branches and backtracking; never fabricate an exact route when the target was not found. |
| FR-09 | P0 | Show live progress: current article, unique articles visited, limit, current depth, elapsed time and backtracking count. Show skipped/failed articles and data-source waiting state where applicable. |
| FR-10 | P0 | Provide Start, Cancel/Stop and Search Again controls; prevent accidental duplicate jobs. Cancelled runs retain partial statistics and are never labelled unsuccessful reachability proofs. |
| FR-11 | P0 | Present terminal statuses defined in Section 7 and never claim a shortest path or definite unreachability based only on a budget/time limit. |
| FR-12 | P0 | Maintain supporting live progress and a bounded DFS graph. Once any commenced run stops, provide the primary, post-run DFS Exploration Tree defined in Section 4.2, representing first-visit parent/child branches in traversal order, alternative outgoing-link counts and inspectable options, actual backtracking chronology, skipped/failed/unvisited states, and the highlighted found path where applicable. Preserve access to all recorded branches/options via bounded inspection; label uninspected or partial counts honestly. |
| FR-13 | P1, optional | Source-only exploration with a default 1,000-article budget and final article/observation report only if approved after the MVP; explicitly excluded from the MVP. |
| FR-14 | P1, optional | Extend the required MVP tree/option inspection and recorded backtracking display with richer interaction, in-session Pause/Resume and advanced event filtering. Large runs must not render every article at once. |
| FR-15 | P1, optional | Export run summary, path, traversal order and relevant metrics in a machine-readable format such as JSON or CSV. |
| FR-16 | P2 | Add an explicitly separate BFS comparison mode. It may report the shortest path only when the search conditions support that guarantee. |

### Link semantics
The graph is directed. A link from A to B does not establish a link from B to A. Backtracking is an algorithmic return to a saved DFS state, not a claim that a reverse hyperlink exists. A page with no *remaining eligible unvisited* outgoing links is an exhausted DFS branch even when Wikipedia displays other links.

## 6. Metric definitions

| Metric | Definition |
|---|---|
| Unique articles visited | Number of distinct, valid canonical article nodes entered by DFS; includes the root and target when entered. Alias URLs and duplicate visits do not add to this count. Merely discovering a link does not count as visiting its destination. |
| Path clicks | Number of directed hyperlink edges in the discovered root-to-target path: number of path articles minus one. Excludes backtracking and network retries. |
| Current depth | Number of edges from the root along the active DFS stack; root depth is 0. |
| Maximum depth | Highest current depth reached during the run. |
| Backtracks | Number of DFS returns from a completed/exhausted branch to a parent; no reverse hyperlink is assumed. |
| Links discovered/examined | Distinguish eligible outgoing hyperlink options extracted from pages from those actually examined by DFS; document counting and deduplication in the architecture. |
| Article outgoing options | Count of distinct eligible extracted link options for an inspected article under the defined link-filter/deduplication rules; includes already-visited and not-yet-examined options. Count is unknown if not extracted and partial if extraction is incomplete. It is not the count of visited tree children. |
| DFS tree children | Count of unique article nodes first entered from that parent in this run. Repeated/cycle links, failed retrievals and unvisited options must not increase this count. |
| Failed retrievals | Article fetch/parse failures, reported separately from valid visited articles and normal exhausted branches. |
| Network requests | Actual data-source requests; distinct from node visits and path clicks. Cached visits can require no new request. |
| Duration | Wall-clock time of the run, including waiting; a paused run may also show active time. |
| Last newly visited article | The most recent canonical article entered, not necessarily the next page after full backtracking. |

## 7. Result behavior

| Status | Meaning and required output |
|---|---|
| Found | Target first visited; stop DFS and display the actual DFS Exploration Tree and the single first-discovered exact source-to-destination link hierarchy, clicks and statistics. Do not claim the route is shortest or unique. |
| Limit reached | Path Finder reached its unique-article budget without finding the target. Display “Not found within N articles”, not “unreachable”. |
| Search exhausted | All reachable eligible branches in the defined graph were exhausted without finding the target, and no unresolved retrieval failure could have hidden a branch. Qualify the result by the defined graph and data observed. |
| Incomplete / data-source blocked | Errors, access restrictions, time constraints or unresolved missing branch data prevented a conclusive result; display partial progress and explanation. |
| Cancelled | User stopped the run; display partial results and explain that the search was interrupted. |
| Invalid input | Search did not start; explain what must be corrected. |

Priority for terminal decisions: a found target succeeds even when it is the last allowed visit; otherwise use the appropriate limit, exhausted, blocked/incomplete, or cancelled status. All commenced runs with recorded traversal data retain their actual exploration tree; only a Found run has a successful source-to-destination hierarchy. An invalid-input request has no traversal to display.

## 8. User experience requirements

The interface should be beginner-friendly and focus on understanding the algorithm.

- A simple Path Finder screen with two initially empty, separately labelled required URL fields (Source and Destination), budget control, example hints and clear validation. No mode selector or source-only entry point in the MVP.
- A supporting live workspace with current article, meaningful counts, visible search state, compact visualization and cancellation.
- A prominent results area with two separately identifiable primary views: **DFS Exploration Tree** (branching, including alternatives, observed option counts and actual backtracking) and **Exact Navigation Path** (a linear, clickable hyperlink hierarchy only if found). The tree remains inspectable after the run, including unsuccessful and interrupted runs.
- The tree needs an MVP mechanism to inspect each recorded node's options and branch history, distinguish explored and unvisited references, and reach collapsed portions without loading everything at once. The linear path should make each next click unambiguous and keep long routes readable. The final arrangement of these views is intentionally deferred to DESIGN.md, guided by the owner's two sketches.
- Show a prominent outcome, path clicks and visited count separately, clickable article URLs, and a short explanation of what DFS did.
- Distinguish root, current, visited, backtracked and target states with labels or shapes as well as color.
- Support readable desktop and mobile layouts, keyboard navigation, accessible contrast and responsive handling of long article titles.
- Runtime retrieval follows the source-aware memory → SQLite → configured Kiwix → protected Live Wikipedia fallback pipeline. Fixture data is internal to automated tests and must never be presented as a runtime source.

Specific colors, typography, layouts and motion behavior will be established in DESIGN.md.

## 9. Non-functional requirements and constraints

- **Correctness:** Every reported path is generated by Guided DFS from observed graph edges. Candidate scores and original link positions produce a reproducible exploration order for unchanged article observations.
- **Responsiveness:** The UI remains usable during long-running searches; progress and cancellation are visible even while waiting for data. No guaranteed completion time for a live search.
- **Scalability:** The search engine must support a configured ceiling of 100,000 distinct articles without relying on unbounded language recursion. Rendering must be bounded independently of traversal size.
- **Responsible data access:** Respect Wikimedia's current automated-access policies, robots rules, applicable attribution/license terms, and request limits. Cache and deduplicate retrievals; honor rate-limit and retry signals. The article budget is not authorization to send the same number of HTTP requests in rapid succession. Use a safe small live-test budget and a compliant source strategy for larger evaluation. Never evade throttling.
- **Reliability:** Handle timeouts, invalid responses, redirects and failures without hanging or declaring a failed retrieval a dead end. Limits must be enforced across retries and jobs.
- **Security/privacy:** Fetch only approved Wikipedia endpoints and validated URLs; prevent arbitrary-host fetches and unsafe redirects. Treat retrieved HTML as untrusted data. No account or unnecessary personal data collection in P0/P1.
- **Transparency:** Indicate data source and errors, and distinguish observed data from estimates. Results may change as Wikipedia articles change.

Reference for the later architecture/rules review: Wikimedia Foundation API Usage Guidelines, https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_API_Usage_Guidelines (verify current access requirements during implementation).

## 10. Acceptance criteria and test scenarios

The P0 milestone is accepted only if all P0 requirements are satisfied and the following scenarios pass. Test algorithm correctness with controlled deterministic article/link fixtures before attempting live crawling.

| Scenario | Expected behavior |
|---|---|
| Both inputs required | Missing source or missing destination prevents search at the frontend and backend; there is no source-only mode. Initial fields are empty. |
| Start equals target | Valid zero-click result; one unique article visited; exploration tree has only the root (source/target); linear hierarchy has no click transitions. |
| Direct hyperlink in a controlled fixture | Valid one-click path if that link is reached under DFS order. |
| Multiple routes to destination | Fixture: Source lists B then C; B → D → E → Destination, and C → Destination. Return the first DFS route Source → B → D → E → Destination (4 clicks), not the shorter 2-click alternative, and stop immediately; C remains unvisited. |
| Exact destination link ranks first | Fixture: Source lists an unrelated B link before a direct Destination link. The verified destination candidate receives the highest score and is explored first. The path contains the actual Source → Destination hyperlink (1 click), with both options retained in original order and separate guided ranks. |
| Branch requires backtracking | First branch explored in order; ordered return events recorded; subsequent branch explored; post-run tree displays both explored branches and identifies backtracking, while the separate linear hierarchy contains only the discovered source-to-target route. |
| Outgoing link options | A fixture with five eligible outgoing options, two visited children, and other unvisited/skipped options displays five observed options rather than two; every recorded option is inspectable, correctly labelled, and retains its extracted order. |
| Uninspected or incomplete article | A page not fetched or with incomplete extraction does not display a fabricated zero or full count; show unknown or partial as applicable. |
| Exact click hierarchy | A fixture whose link visible label differs from its target title, including a redirect case, displays the actual original link label/href and resolved next article in order. Each reported transition can be followed and the click count is correct. |
| Directed cycle and duplicate link | No repeated canonical article visits; algorithm terminates correctly. |
| Target reached on final allowed visit | Found, not Limit reached. |
| Target not found within budget | Limit reached with truthful count, never a definitive unreachable message; partial DFS tree remains available and no successful hierarchy is displayed. |
| Finite disconnected fixture | Search exhausted once all reachable branches are explored without failures. |
| Redirect aliases/fragments | Resolved canonical identity counted only once; correct path semantics. |
| Network failure or throttling | Bounded handling, visible status, partial output if needed; no fabricated results or disproof of reachability. |
| Invalid input or unsupported URL | Clear validation error; no arbitrary-host requests. |
| User stops job | Cancelled with partial metrics and the inspectable recorded tree; no new traversal work after cancellation takes effect; no fabricated successful path. |
| Live Film → Marvel Comics | Run a safe bounded search against actual Wikipedia data. A found, limit reached, exhausted or incomplete result is acceptable if truthful and algorithmically correct. |
| Visualization fixture | Live graph reflects actual events; after completion the exploration tree preserves every recorded first-visit branch/option and backtrack record through bounded inspection, and separately highlights the successful path if found. Displayed counters remain accurate when the view is bounded. |
| Large fixture | Search up to 100,000 nodes without recursion overflow or full-graph rendering; cancellation and result reporting remain correct. |

Optional P1 features require their own approval and acceptance criteria before implementation; source-only 1,000-article exploration, pause/resume and export must not be prerequisites for the MVP.

## 11. Success and release criteria

- All required acceptance cases pass; no invented data, invalid paths or repeated canonical visits.
- The first-time student can configure a search without needing to understand the application's internals.
- The user can inspect the post-run DFS tree, its branching options, status counts and actual backtracking, then follow the separately displayed exact successful click hierarchy in Wikipedia if found.
- No source-only workflow exists in the MVP. Both article inputs are required.
- A 100,000-node controlled test passes. A full 100,000-page live crawl is not necessary for MVP acceptance and must not be promised without a suitable data source and operational validation.

## 12. Approved decisions and change control

Historical version 1.0 decisions (the release-order decision is superseded by the v1.1 MVP clarification below):
1. **Language:** English Wikipedia only.
2. **Development priority:** Path Finder first, followed by the 1,000-article Exploration Mode. BFS remains a later optional enhancement.
3. **Hyperlink scope:** Valid article-to-article internal hyperlinks within the article content, excluding site navigation and non-article links; preserve the first eligible link order for deterministic score ties.
4. **First version complexity:** Functional DFS with live progress and graph visualization, not a text-only application. P0 implements bounded live visualization; richer interactive controls are P1.

Unchanged baseline requirements from the draft: the 100,000-article maximum budget (initial default 1,000), no login or paid APIs for P0/P1, responsible Wikimedia access, truthful result statuses and separate path-length versus visited-article metrics. The full live-crawl limit is not a guarantee or permission to overwhelm Wikipedia.

Version 1.1 — owner clarification superseding any conflicting v1.0 scope:
1. The MVP strictly requires both source and destination. No source-only or mode-selection workflow; source-only exploration is an optional post-MVP concept requiring approval.
2. The first primary result is the branching DFS Exploration Tree after iteration ends, including per-article observed outgoing link counts and inspectable options, visited/abandoned/unvisited branches, and actual backtracking records. The owner's second sketch is the conceptual reference, not a mandated visual layout.
3. The second primary result is the exact linear navigation hierarchy of links the user must click to reach the destination from source, as in the owner's first sketch. It excludes backtracking and other branches and includes the observed link label/href for each transition.
4. Specific frontend layout and interaction design remain open for DESIGN.md. The existing live progress requirement remains a supporting MVP capability, not a replacement for the two required post-search views.

Version 1.2 — historical documentation clarification, superseded by the UI Module 4 amendment below:
1. Added MVP user stories linked to the existing functional requirements. They clarify the approved scope without adding new features.
2. At that revision, multiple-route behavior used strict DFS and original-link order. UI Module 4 later replaced this with the single supported Guided DFS ranking; BFS and all-path enumeration remain out of scope.

This document is the approved product requirements baseline. Architecture and design decisions must satisfy it. Any proposed scope or requirement change must be approved by the project owner and reflected in the affected project documents before implementation.

## 13. Owner-approved performance Module 4 — Guided DFS scoring (historical design, runtime exclusivity updated in §18)

Guided DFS is the sole supported algorithm. It uses the existing provider hierarchy, article observations, API limits, article budget, cancellation flow, result records and provenance rules. The earlier optional-mode selector was removed by UI Module 4.

- Guided DFS scores candidates from available destination title, candidate title, observed link label and local context. Exact canonical destination identity is highest priority. An exact normalized title or label can rank next while canonical identity is verified through the normal provider path; it cannot by itself prove the target was reached.
- A candidate's score changes only its position in the exploration order. The original link list, DOM order, `orderIndex`, href, label, context and source/snapshot evidence remain unchanged. A separate guided rank records the order in which candidates were considered.
- Guided traversal remains iterative DFS: the top-ranked eligible candidate descends first, alternatives remain recorded and available, cycle detection and backtracking remain active, and every path transition comes from an observed hyperlink. The first actual route found under this order is returned.
- Guided DFS does not guarantee the shortest path. Its relevance estimate is deterministic and lightweight, not a semantic model or proof that two topics are connected.
- Acceptance evidence includes exact-target priority, deterministic scoring/ties, cycles, backtracking, misdirection, unreachable target, exact path reconstruction and source provenance.

Module 4 benchmark results and limits are in [PERFORMANCE.md](PERFORMANCE.md). No further dataset was downloaded, and the Module 4 branch is not merged to `main`.

## 14. Owner-approved amendment — Module 5 final integration

The owner authorized final integration and production-readiness validation after performance Module 4. This work preserved the two required article inputs, the then-supported Strict and Guided modes, provider/cache/request/cancellation/path-evidence contracts and source provenance. UI Module 4 later removed Strict support; the historical benchmark data remains documented as a pre-removal comparison. No additional traversal algorithm or dataset was introduced.

- Final real-world validation uses a bounded eight-pair sample and reports observed outcomes only. Guided found 5/8 hybrid sample routes and Strict found 0/8 under the same 100-article budget and eight-API-request cap. The local-only sample resolved both inputs for 1/8 pairs; its Guided run found that route and its Strict run reached the 100-article limit. These are snapshot-specific sample results, not general success guarantees.
- The application is production-startable as a local loopback process, but public hosting and deployment remain out of scope and require separate owner approval. Kiwix, Live Wikipedia, SQLite cache and their source/snapshot evidence remain optional/configuration-dependent as defined by the architecture.
- The final UI, operational failure cases, documentation, automated suites and production start path are verified in [PERFORMANCE.md](PERFORMANCE.md), [TASKS.md](TASKS.md) and [MEMORY.md](MEMORY.md). Final integration into `main` was separately authorized and completed; public deployment is not authorized.

## 15. Owner-approved amendment — Module 1 interface restructuring

On 2026-12-22, the owner authorized a presentation-only restructuring of the existing results workspace. This amendment supersedes the visible inspector, accessible article list and activity/history-panel requirements in §§8 and 10 while preserving the underlying product records and API contracts.

- The React Flow DFS exploration tree is the full-width primary result and uses a taller responsive canvas. The separate exact navigation path, search controls, statistics, source labels, cancellation, follow-current option, minimap and viewport controls remain available.
- The permanent article inspector, expandable accessible article list, and visible traversal/backtracking history panel are removed from the current interface. Graph nodes and essential controls retain native keyboard interaction and accessible labels.
- Recorded nodes, selected-node state, option retrieval, guided relevance evidence, ordered traversal events and backtracking evidence remain in application state and the existing API. The inspector rendering and option logic are retained but hidden until separately authorized Module 3 interface work; no backend endpoint or contract changes are part of this amendment.
- The current canvas renders a bounded first window of up to 100 recorded articles. Removing the list also removes its visible paging affordance; a future module may restore bounded tree navigation under its own approved scope. The full recorded tree and history remain available through existing API routes.
- At the time of this amendment, UI Modules 2 and 3 were not authorized. Later UI Module 2, Module 3 and Module 4 amendments supersede that staged state and are complete.

## 16. Owner-approved amendment — UI Module 2 tree and theme

The owner authorized Module 2 on the `ui-ux-improvements` branch. Preserve the Module 1 full-width results workspace and use the previously finalized oval article nodes, dashed smooth Bézier edges, and hierarchical DFS tree. Do not introduce another graph design or restore the inspector, article list, or history panel.

- Preserve the exact path, search controls, statistics, follow-current behavior, node selection, responsive layout, and accessibility. Actual visit and return events drive smooth forward-entry and backtracking cues; source, destination, current, visited, failed, and backtracked states remain visibly and textually distinct.
- Dark mode is the explicit default. A labelled theme control switches between complete dark and light palettes and saves the selection in `localStorage`. The selected theme does not follow or change with the operating-system preference and does not reset an active search.
- Preserve the existing 100-node canvas window and hierarchical layout. The full tree and ordered event evidence remain available through existing API pages; this amendment does not add a tree pager or alter backend records, DFS, providers, caches, database, contracts, or shared types.
- The Module 2 work is frontend-only apart from test-port isolation. Its fixture tests, performance measurement, and limitations are recorded in TASKS.md, PERFORMANCE.md, and MEMORY.md. Module 3 is documented in the later UI Module 3 amendment.

## 17. Owner-approved amendment — UI Module 3 full-screen article inspector

The owner authorized a frontend-only full-screen inspector on `ui-ux-improvements`, preserving the completed Module 1 and Module 2 interfaces. Selecting or keyboard-activating any visible recorded article node opens a full-screen accessible dialog. The tree remains mounted underneath and the active search continues. Close and Escape restore the previous React Flow pan/zoom and focus the initiating graph node.

The dialog shows only recorded article identity and traversal information: canonical title/URL, depth, state, parent, observed hyperlink count, visited-child count, extraction/provenance/snapshot information, and parent/child records represented by loaded nodes. Observed outgoing links come from the existing paged run-options API, remain in original extraction order, and support search, pagination, and visited/not-visited filtering. The actual recorded option status remains visible; Guided score and ranking reasons appear only when the run record includes them. Loading, empty, and API error states are explicit. Inspecting a run does not call Wikipedia, alter DFS, pause or restart the run, or change the 100-node tree window.

The inspector follows both existing themes, supports compact screens, moves focus into the dialog, traps Tab navigation, and returns focus to the selected node. No backend endpoint, DFS algorithm, provider, cache, database, API contract or shared type changed. The existing oval nodes, dashed smooth Bézier edges, hierarchical tree, exact path, statistics and live animations remain.

## 18. Owner-approved amendment — UI Module 4 Guided DFS exclusivity and visualization

Guided DFS is now the sole supported traversal algorithm. The traversal-mode selector and runtime `TraversalMode` contract are removed. The start request and job response do not contain a traversal-mode field. The shared request schema rejects obsolete explicit `traversalMode: "strict"` requests (and other mode values) as invalid input; it does not silently substitute Guided DFS. Existing Guided relevance scoring, deterministic original-position tie-breaking, iterative stack traversal, visited identities, backtracking, budgets, cancellation, progress events and exact observed path reconstruction remain authoritative. Guided DFS is not BFS, an optimal-path algorithm or a shortest-path guarantee.

The finalized oval nodes, dashed smooth Bézier edges, top-to-bottom hierarchy, full-width canvas and light/dark themes remain. Actual `node_entered` and `branch_returned` events drive forward-entry and return cues. Active, visited, backtracked, failed, destination-found and exact-path states stay distinct. The successful path highlight is derived from stored `NavigationPath` steps, option IDs and canonical endpoints; parent/child adjacency alone cannot create a path highlight. Non-path explored branches remain visible under the existing 100-node canvas cap. When path articles fall outside that window, the interface says how many are hidden and highlights only visible nodes and recorded path edges.

The full-screen inspector remains available and continues to show recorded option order, priority scores and ranking reasons. Theme changes and inspection do not alter active run state. Automated coverage exercises Guided-only ranking, old request rejection, exact path evidence, visual event states, the display cap, both themes, cancellation and inspector operation during traversal. No provider, cache, database, dataset, API rate limit or external request behavior changed.

## 21. Owner-approved UI Module 5 — scalable exploration tree and performance

The fixed first-100-node visibility restriction is removed. The canvas reads the full recorded first-visit tree in bounded pages of 200 and offers explicit progressive loading with a loaded/total count. React Flow uses viewport-aware node rendering so loading a later page does not require mounting every loaded article component. Article title search operates over loaded records and identifies when more pages must be loaded; **Jump to destination** loads recorded pages until the actual destination is present. The exact navigation path remains separately paged and complete, and path highlighting is applied only where the matching recorded node and option ID have been loaded. The UI discloses unloaded tree articles and unloaded successful-path articles.

Node positions are assigned once in first-visit order by depth lane and remain stable as pages append; positions do not depend on later descendants. Original option order, Guided DFS ordering and path evidence remain distinct. The finalized oval nodes, dashed smooth Bézier edges, top-to-bottom hierarchy, full-width canvas, themes, follow-current behavior, keyboard access, reduced-motion behavior and inspector remain.

Article option search reads stored option pages from the existing run API and cancels obsolete browser requests when the query changes. It keeps at most one 50-option API/search batch in frontend state rather than accumulating all options for a high-degree article; original order and stored Guided score evidence are retained. No article inspection causes an external Wikipedia request. These UI changes do not alter the DFS algorithm, provider, database schema, shared contract or API shape. The in-memory run store now accounts for event-record bytes incrementally while enforcing the existing record, aggregate and finalization limits.
