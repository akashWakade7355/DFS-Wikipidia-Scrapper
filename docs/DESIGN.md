# WikiPath — UI/UX Design Specification

| Field | Value |
|---|---|
| Document | DESIGN.md |
| Version | 1.7 |
| Status | UI Modules 1–4 complete; performance behavior preserved |
| Requirements baseline | PRD.md v1.9 |
| Technical baseline | ARCHITECTURE.md v1.9 |
| Scope | MVP: Guided source-to-destination DFS Path Finder |
| Visual direction | Dark-default theme toggle, graph-first technical workspace with vertical results and event-driven traversal animation |

> This document specifies the frontend experience, visual language, component behavior and design acceptance criteria. It is not application implementation. The original branching-tree and linear-link sketches supplied by the owner are the conceptual references. The previous animated preview is illustrative, not evidence of a real Wikipedia route or finalized interface.

## 1. Design goals

1. Make both required results immediately understandable: the full recorded **DFS Exploration Tree** and the separate **Exact Navigation Path**.
2. Help students understand visits, unexplored link options, cycle skips and backtracking without requiring them to know the underlying code.
3. Make the exact sequence of Wikipedia clicks easy to follow, while distinguishing the first DFS-discovered route from a shortest path.
4. Keep the experience usable during long searches, with honest progress, visible limits, cancellation and clear partial-result states.
5. Provide a responsive, keyboard-accessible interface that can inspect very large recorded trees without attempting to draw every node.
6. Prefer a functional technical workspace over decorative marketing. No dashboard filler, hero images, unrelated illustrations, onboarding walls or excessive badges.

## 2. Core information architecture

One Path Finder workspace, with three progressive states. These are UI states, not separate search modes.

| State | Main content | Primary action |
|---|---|---|
| Configure | Required source/destination URL inputs, budget, concise DFS explanation, live-access constraints | Start search |
| Searching | Locked run configuration, live metrics, updating tree, node inspector, recorded activity, Cancel | Cancel search |
| Result | Terminal outcome, final exploration tree, exact navigation hierarchy if found, metrics and recorded activity | Inspect result or Search again |

No registration, mode picker, source-only field behavior, BFS selection, shortest-path toggle or search-history page in the MVP. Use a single page with progressive disclosure and local view state; exact route paths are not a separate page requirement.

## 3. Visual identity and design tokens

### 3.1 Direction

A modern, restrained educational developer tool: neutral surfaces, subtle borders, readable typography, purposeful colors for DFS states, and an understated logo/wordmark. The tree itself is the primary visual, not a decorative background image.

The application starts in dark mode unless the user has explicitly saved a light preference. A labelled theme toggle switches to light or dark and persists the choice in `localStorage`. Do not follow OS appearance or change theme when the OS preference changes. A theme change must preserve the current run, selected article, statistics, exact path, and graph viewport. Neither theme replaces meaningful text labels, edge styles or icons. Use shared semantic tokens and validate rendered contrast.

### 3.2 Color palette

Hex values are the approved initial design tokens, not a substitute for validating rendered contrast. Use semantic tokens consistently, not hardcoded status colors in individual components.

| Token | Light mode | Dark mode | Usage |
|---|---|---|---|
| Page background | #F5F7FA | #0F172A | Main workspace |
| Surface | #FFFFFF | #172033 | Cards, inspector and controls |
| Secondary surface | #F1F5F9 | #202B40 | Subtle grouping / inactive areas |
| Primary text | #111827 | #F1F5F9 | Titles, article labels and text |
| Secondary text | #475569 | #A9B7CC | Supporting labels, meta information |
| Border (decorative) | #D8E0EA | #34445D | Panels and separators |
| Control / focus border | #64748B | #94A3B8 | Interactive boundaries, focus indicators |
| Brand / focus | #1D4ED8 | #93C5FD | Primary button, focus and selected state |
| Current state | #FFFBEB with #92400E outline | #3F321B with #FBBF24 outline | Current active DFS article |
| Visited state | #E0E7FF with #3730A3 outline | #312E81 with #C7D2FE outline | Entered article |
| Source state | #EFF6FF with #1D4ED8 outline | #1E3A5F with #60A5FA outline | Root article |
| Found path | #047857 | #6EE7B7 | Verified successful path and target |
| Found surface | #ECFDF5 | #173C32 | Found result/card |
| Backtracked | #92400E | #FDBA74 | Normal exhausted branch / return event |
| Backtracked surface | #FFFBEB | #3F2C1F | Backtracked node |
| Failed | #B91C1C | #FCA5A5 | Failed lookup or extraction |
| Failed surface | #FEF2F2 | #452529 | Failed state |
| Pending / reference | #475569 | #CBD5E1 | Unvisited or skipped option |
| Pending surface | #F1F5F9 | #243247 | Unexplored option chip |

Use white foreground on the light-mode primary blue button, and dark navy foreground on its light-blue dark-mode counterpart. Semantic text on tinted surfaces must pass contrast tests. Do not draw an entire graph in multiple bright colors; use status distinctions on nodes and edges only where informative. Thin decorative canvas grid dots are not essential data. Distinguishable graph nodes and semantic edges must have sufficient contrast and non-color cues.

### 3.3 Typography and spacing

- Primary typeface: system sans-serif stack (system-ui, -apple-system, Segoe UI, sans-serif); use a local/system monospace stack for URLs, sequence IDs and compact technical fields. No webfont dependency needed for MVP.
- Type scale: app title 20px / bold, main heading 28–32px on desktop and 24–28px on mobile, result/section heading 18–20px semibold, body 14–16px, graph node title 13–14px semibold, metadata 12–13px. Use tabular numerals for counters.
- Spacing scale: 4, 8, 12, 16, 24, 32 and 48px. Page gutter 24–32px desktop, 16px tablet/mobile. Panel padding 16–24px.
- Shape: oval article nodes; dashed smooth Bézier tree edges; preserve the top-down hierarchical first-visit layout. Controls use 8px corners and main panels 12px corners. Use restrained shadows only where a floating overlay needs separation.
- Primary controls at least 40px high, 44px for touch, with comfortable spacing. Never shrink important information to fit overcrowded node cards.
- Avoid decorative numbered navigation, excessive badges or redundant headings. Actual DFS event numbers and click-step numbers are meaningful and should be retained.

## 4. Search configuration screen

### Desktop wireframe

```text
+--------------------------------------------------------------------+
| WikiPath                                          [About DFS]      |
+--------------------------------------------------------------------+
|                                                                    |
|                  Find a path through Wikipedia                     |
|       Follow the real links between articles using DFS.             |
|                                                                    |
|       Source article URL *                                         |
|       [ https://en.wikipedia.org/wiki/...                   ]       |
|                                                                    |
|       Destination article URL *                                    |
|       [ https://en.wikipedia.org/wiki/...                   ]       |
|                                                                    |
|       Maximum unique articles [ 1000               ]              |
|       Live access constraints (expand for current details)         |
|                                                                    |
|                         [ Start search ]                           |
|                                                                    |
+--------------------------------------------------------------------+
```

Only source and destination are required user-entered input fields; maximum articles is a configurable constraint, not a third search endpoint. Start with empty URLs and default article budget 1,000. Show example URLs as placeholder/hint content only; placeholder text is never a submitted value. No sample-filled input, automatic run or hidden default destination. The initial form should be centered, max width approximately 680px, without unnecessary navigation or sidebars.

- Labels: Source article URL, Destination article URL, Maximum unique articles.
- Both URL fields have clear required indicators; use type/url and accessible descriptive help, paste-friendly controls and full-value interaction even when a long URL is visually shortened.
- Budget accepts integer 1–100,000, with explicit default. Applicable live request/time limits and data-source constraints are displayed near Start; distinguish requested article budget from operational caps.
- Do not display a provider, fixture-demo or traversal selector. Guided DFS is the only traversal algorithm. Identify the actual configured Kiwix/Live source provenance and show an actionable unavailable message if no runtime source can retrieve the requested input.
- Enable Start only when local shape checks pass on both URLs and budget. Resolve article identities on the backend after Start; display a brief Validating state, actionable missing/invalid URL messages and provider-error states.
- About DFS is a small nonessential educational explanation, expandable inline; not a separate feature or route. Avoid mandatory tutorials.
- Use plain CTA “Start search”. Show “Validating…” / “Starting…” while a request is pending, not an endless spinner. Prevent duplicate starts. Restore inputs after invalid validation and focus the first invalid field or error summary.

## 5. Live traversal workspace

### Desktop wireframe

```text
+--------------------------------------------------------------------------+
| WikiPath     Film → Marvel Comics                    [ Cancel search ]  |
| Searching · DFS · Live Wikipedia                                          |
+--------------------------------------------------------------------------+
| Articles visited | Current depth | Backtracks | Elapsed                   |
|  38 / 1000       |  7            |  13        |  00:46                    |
+----------------------------------------------------+---------------------+
| DFS exploration tree                               | Current activity    |
| [Fit visible] [Source] [Current]  [−] [+]           | Visit: Page F       |
|                                                    | Active DFS stack    |
|                     [Source]                       | Source > ... > F    |
|                ┌────────┴─────────┐                |                     |
|          [Returned]         [Current path]         | Selected article    |
|                                 │                  | 8 observed options  |
|                             [Page F]               | 2 visited children  |
|                          ···    ···                | [View link options] |
|                  [Pending references]              |                     |
|                                                    | Traversal activity  |
|  Legend: Current · Returned · Unvisited · Found    | #27 Return X → Y    |
|                                                    | #28 Enter F         |
+----------------------------------------------------+---------------------+
| Exact navigation path — Destination not found yet                         |
+--------------------------------------------------------------------------+
```

All names and metrics in this wireframe are illustrative. Actual UI values come only from backend state.

### Live header and metrics

The run header displays source → destination, DFS, Live Wikipedia source, connection/wait status and Cancel. Canonical article titles replace input URLs once resolved; allow inspection of original and canonical URLs. Keep configuration read-only during the active run; changing inputs requires cancellation or a new completed-state search. Cached retrieval may be identified in detail where relevant.

Show four primary live counters: unique articles visited / requested limit, current DFS depth, normal backtracks, elapsed time. Show provider waiting, network requests, failed retrievals and operational limits as compact secondary details where relevant, not decorative tiles. An optional thin article-budget utilization meter must be labelled as budget used, never percent probability of finding a path or percent completion. Do not display a predicted remaining time without reliable data.

Current activity states are clear phrases: “Inspecting article”, “Following link”, “Backtracking”, “Waiting for Wikipedia”, “Reconnecting”, “Cancelling”. Show cached retrieval as such. The active stack displays a bounded breadcrumb (source, relevant recent ancestors, current article) with an accessible way to inspect omitted ancestors. Display exact depth even if most ancestors are hidden.

The graph updates from real events; the node inspector may follow the current article by default but manual inspection disables automatic selection until the user selects “Current”. Do not pull the user away from a manually selected branch during ongoing traversal.

Cancel remains visible near the run status. On click, request backend cancellation, display Cancelling until confirmation, then present Cancelled and preserve the recorded tree. No pause/resume button, animation replay as a live control, or speed option in P0; the frontend does not independently manipulate DFS execution.

## 6. Primary result A — DFS Exploration Tree

This is the central product feature and must resemble the owner's branching reference sketch rather than a force-directed hairball or only the successful path.

### 6.1 Layout and meaning

- Use React Flow to render a top-down rooted tree with orthogonal or gently curved connectors. The source is at the top. Children branch horizontally in first-visit order, left to right; deeper visited articles appear on subsequent levels.
- Actual tree edges connect the canonical page from which DFS first entered a new article to that newly visited article. They represent observed hyperlinks with forward direction only.
- Use the stored extracted link order to position/inspect alternatives. Do not alphabetize or reorder siblings according to visual preference. Never fabricate nodes/edges for articles not discovered.
- Actual visited child nodes and outgoing link references are distinct. If pending alternatives are shown on the canvas, use lightweight dashed/outlined reference cards or a collapsed group such as “+12 unvisited options”. They are not tree children and must not add to the visited count.
- Cycle/already-visited options remain in the authoritative recorded option data and must not duplicate canonical nodes. The retained inspector can render these options when a future approved view is available.
- Show recorded first-visit tree branches that were later abandoned or exhausted; never hide them because the destination was found. Highlight the successful route with green forward connectors and path state without erasing other branch states.
- A temporary amber dashed return indicator with arrowhead can visualize an actual recorded return from child to parent; label it “DFS return”, not a Wikipedia hyperlink. The visible activity/history panel is removed by Module 1, while the ordered backend history and event-driven return cue remain. Do not treat a return as a permanent reverse graph edge.

### 6.2 Article node component

Default node width approximately 175–220px, min height approximately 76px; responsive to label length within bounds. Compact mode may use shorter labels/width but must maintain legibility. Show:
- article title (up to two lines visually and available through the graph node's accessible name);
- meaningful state tag/icon (e.g., Source, Current, Visited, Backtracked, Failed, Destination);
- observed outgoing option count, explicitly different from visited child count;
- expand/collapse affordance for recorded children when applicable;
- selected outline independent of traversal state.

Example (synthetic):

```text
┌──────────────────────────┐
│ Page 3         [Visited] │
│ 5 observed link options  │
│ 2 visited children   [▾] │
└──────────────────────────┘
```

For unknown inspection show “Links not inspected” rather than “0 links”. For incomplete extraction show “Partial: N observed options”. When actual extraction yielded zero eligible options, show “0 eligible options”. Source/destination/canonical title identity must remain evident even when a node is highlighted as a member of the successful path.

### 6.3 Visual state system

| State | Appearance | Meaning |
|---|---|---|
| Source | Source label, distinct root outline | Starting article; can also be current/on the found path. |
| Current | Blue emphasized border, Current label, subtle focus transition | The article on top of the active DFS stack. |
| Visited / active ancestor | Neutral or subtle blue fill, Visited/Active path state | Canonical node entered by DFS. |
| Exhausted / backtracked | Amber tinted fill and return icon/label; historical connector may use a subtle amber style | Normal branch completed and returned. |
| Unvisited option | Muted, dashed reference card/group, Pending label | Link was observed but its target was not entered. |
| Already visited / cycle | Neutral dotted reference indicator with link/jump affordance | Existing canonical node; no new visit. |
| Failed | Red tint, alert icon and explicit error/partial label | A fetch or resolution failed; not proof of exhaustion. |
| Successful path | Green emphasized forward edge and path indicator | First DFS-discovered parent chain to destination. |
| Destination reached | Green outline, target/check icon and “Destination reached” | Canonical destination was actually visited. |
| Selected for inspection | Distinct focus/selection ring | UI selection only, not a traversal state. |

For overlapping status semantics use labels/icon composition, not a single ambiguous color. A target hyperlink that was only discovered but not visited is “Destination link · Unvisited”, not “Destination reached”.

### 6.4 Canvas interactions

- Pan by dragging blank canvas; zoom controls for +/−, fit visible tree and reset/center source. Use an explicit touch alternative; don't trap page scrolling unexpectedly.
- Click or keyboard-select any visible article node. Selection does not fetch another Wikipedia page or change DFS order; it retains selected-node state and loads the existing recorded options for the later inspector view. Keep node dragging/edge creation disabled; positions are determined from recorded hierarchy.
- Expand/collapse recorded child groups with visible counts. Above the visible-node cap, show collapsed segments or load a bounded page of children; include navigation to source, current node or found destination when relevant. Do not send the full graph to React Flow simply to hide nodes.
- Provide a “Show found path” focus action after success for nodes in the rendered window. If the path is too deep for one viewport, focus a bounded segment and preserve exact path access below. Fit refers to visible nodes, not the entire explored graph.
- Native graph-node buttons carry accessible article, depth and status labels, expose selection with `aria-pressed`, and remain keyboard-focusable. The visible article list has been removed; do not restore it in this module.
- Only display meaningful controls. Do not make graph coordinates or drag position part of stored traversal evidence.

### 6.5 Staged article inspection and branch history

Module 1 removes the right-side inspector and visible traversal/backtracking history section. The canvas uses the available content width without reserving a column. The existing selected article state, source/snapshot metadata, option retrieval, relevance evidence and inspector rendering/pagination logic remain hidden for possible reuse in a separately approved Module 3 full-screen inspector. Do not add a modal, drawer or replacement inspector here.

Traversal events continue to arrive from SSE, synchronize from the existing history API, update tree state and drive return cues. The existing bounded ordered event records and history endpoint remain intact. This presentation change does not discard or reorder backend evidence.

## 7. Primary result B — Exact Navigation Path

The exact route is a clean vertical hierarchy inspired by the owner's first sketch. It must be separate from the exploration tree; a highlighted graph alone is not enough.

### Approved vertical result workspace layout

```text
+------------------------------------------------------------------------+
| Destination found                         [Search again]              |
| Source → Destination     [View tree] [View exact path (N clicks)]        |
| Path clicks: N             Articles visited: M             Backtracks K |
+----------------------------------------------------+-------------------+
| DFS EXPLORATION TREE                               | Node inspector    |
|                                                    | Link options /    |
|  All recorded visited branches and alternatives    | activity          |
|  Highlighted first discovered route                |                   |
|                                                    |                   |
+----------------------------------------------------+-------------------+
| EXACT NAVIGATION PATH                                                  |
| N clicks · First DFS-discovered route (not necessarily shortest)       |
|                                                                        |
| ● 0  Source article                              [Open Wikipedia]      |
| │    On Source, click “observed link text”                              |
| ↓    Original hyperlink / optional section / redirect                   |
| ● 1  Intermediate article                       [Open Wikipedia]      |
| │    On Intermediate, click “observed next link text”                   |
| ↓                                                                      |
| ● N  Destination article                         [Open Wikipedia]      |
+------------------------------------------------------------------------+
```

The full-width tree is the primary visual result, followed by the separate full-width exact navigation path. The path jump link remains. There is no reserved inspector column, article list or visible history section. The same single-column order applies on narrow screens.

### Step component and interaction

- Root = step 0 with source title, safe canonical URL and open article link.
- Each numbered click transition says exactly: “On [current article], click ‘[recorded hyperlink label]’.” Provide the original safe click URL/href and the next article, plus optional location/context and redirect relationship.
- The clickable action associated with a transition opens its actual recorded safe link, not a generated search URL. Separate “Open article” actions indicate a canonical article URL. If a label is unavailable because it was not text, state so and show recorded href/context; do not fabricate clickable text.
- Draw a downward arrow/rail between articles to make the navigation order unmistakable; no backward arrows, cycle nodes, abandoned branches or unrelated options in this view.
- Destination is clearly identified as reached. Click count = number of hyperlink transitions, not visits or backtracks; label “Path clicks” distinct from “Articles visited”. Explicitly state that the route is first discovered by DFS, not necessarily the shortest.
- Redirect references show what the user actually clicks and the resulting canonical article; no extra click is added for an automatic redirect.
- Zero-click case: display one article marked Source and Destination, “0 clicks”, no transitions; the tree is the root, with outgoing links uninspected.
- Very long routes remain accessible through ordered pagination or virtualization displaying absolute step indices and the full total. Keep source and destination summaries visible and offer navigation to the first/last step. Never truncate the actual route in a way that changes its asserted click count.

If the target is not found, the Exact Navigation Path section has a clear, concise state-specific explanation: “No destination path found in this run.” Do not show a candidate path or illustrative chain as a real result. Preserve the inspection tree and recorded events.

## 8. Animation and motion specifications

Animated traversal is the approved standard MVP experience. Animation shows genuine DFS behavior rather than creating it. Backend event IDs, timestamps and stored node/option state are authoritative. Reduced-motion users receive an equivalent immediate-state experience.

| Event | Visual transition |
|---|---|
| Enter source | Source node appears with source label; current outline moves to it. |
| Options extracted | Show exact observed option count; reveal bounded option references or grouped overflow with a short fade. |
| Enter first unvisited neighbor | Add actual child node and forward edge; emphasize the current node; optional short blue edge-travel transition. |
| Skip already visited/cycle | Update option status and brief activity entry; do not add a duplicate node. |
| Normal backtrack | Mark the completed branch amber with Backtracked label; briefly indicate child-to-parent DFS return using a dashed amber motion/arrow and update active stack. |
| Failed retrieval | Update failure/partial state; display reason; do not visually mark it as an ordinary exhausted branch. |
| Target found | Stop generating visit motion; persist the final tree; highlight the recorded parent path green; reveal exact linear hierarchy and Found status. |
| Cancelled/limit/incomplete | Halt new traversal motion; keep the last consistent observed tree and show explicit outcome/reason. |

Initial approved timing ranges: 150–250ms node/edge state transitions; 250–350ms edge-travel or return cue; no looping ornamental motion. Update authoritative counters immediately even when visual events are batched. In a fast run, coalesce layout/paint updates to a bounded visible set, but preserve complete ordered event history. Do not slow backend DFS to make every animation visible or create fake events during a provider wait.

Use smooth pan only when following the current node and only within the user's opt-in current-follow view; manual panning/selection disables forced recentering. Honor reduced motion with instant state changes, no travelling dots, pulse, zoom or automatic pan. Screen readers receive meaningful status summaries, not announcements on each frame.

## 9. Terminal, validation and exceptional states

| State | Heading / message | Result behavior |
|---|---|---|
| Ready | “Find a path through Wikipedia” | Empty URL fields; no tree or invented counters. |
| Validation error | “Enter a valid English Wikipedia article URL.” | Preserve form and focus field; show exact actionable reason; no traversal results. |
| Validating | “Validating source and destination…” | Disable duplicate Start; show Cancel if a job exists and can be cancelled. |
| Running / provider waiting | “Searching…” / “Waiting for Wikipedia…” | Actual counts, current activity, available tree; don't imply completion progress. |
| Reconnecting | “Connection interrupted. Reconnecting…” | Keep last acknowledged data, mark it stale until authoritative state is synchronized; do not invent activity. |
| Found | “Destination found” | Verified tree plus exact hierarchy; show separate counts and click length. |
| Limit reached | “Not found within N articles.” | Retain actual tree and counters; no successful hierarchy. Never say globally unreachable. |
| Search exhausted | “No route found in the explored graph.” | State the defined graph/conditions; no unresolved failure can conceal branches for this status. |
| Incomplete / blocked | “Search incomplete — [reason].” | Retain partial tree, distinguish provider/resource limit from article limit, allow Search again. |
| Cancelled | “Search cancelled.” | Preserve recorded partial tree. Do not present cancellation as proof that no route exists. |
| Result expired | “This search is no longer available.” | Explain in-memory session/expiry; offer a new search; do not fabricate prior data. |

Use a clear terminal summary above both primary result sections. Keep important errors inline, not solely transient toast notifications. Search again returns to editable inputs; leave continuity to the user (retain the previous source/destination as editable values after explicit Search again, never automatically run). A new confirmed Start replaces the active displayed run; no cross-session history page. Initial cold-load fields remain empty as required by the PRD.

## 10. Responsive layout and accessibility

| Width | Layout |
|---|---|
| Desktop >= 1100px | Full-width workspace with max content width ~1440px; full-width tree canvas and exact path below. Header and metrics remain compact. |
| Tablet 768–1099px | Metrics in wrapping grid; full-width tree and exact path stacked below. |
| Mobile < 768px | Single-column configuration and results, two-column metric grid if readable, taller bounded graph canvas, explicit zoom/pan/focus controls and vertical path below. |

Use responsive sizing, not fixed app widths. Long article labels wrap or truncate only with an accessible full-title name; URLs may wrap or use a copyable text treatment without creating horizontal page overflow. Graph panning is contained within its canvas. Use page scrolling for the workspace, no nested inaccessible scroll traps. The current canvas uses `clamp(560px, 70vh, 820px)` at desktop, `clamp(500px, 68vh, 700px)` at tablet and `clamp(420px, 62vh, 600px)` on narrow mobile widths.

Accessibility target: WCAG 2.2 AA relevant to the MVP. Normal text should meet 4.5:1 contrast; large text and essential graphical/UI component boundaries should meet applicable 3:1 contrast requirements. Test actual palette pairs and rendered focus/hover/disabled/error states, not only token names. Maintain clear keyboard focus, native button/label semantics, logical order, meaningful aria labels and non-color status signals. Graph nodes and essential controls remain keyboard accessible; node names include article, depth and status, with selection exposed through `aria-pressed`. Keep a skip/jump link to the exact path. The owner-approved Module 1 amendment removes the visible tree/list alternative; do not imply it is currently available. Use polite live announcements for meaningful run states and terminal outcomes; avoid announcing every visit in a long crawl. Respect prefers-reduced-motion.

## 11. Reusable UI components and responsibilities

| Component group | Responsibility |
|---|---|
| AppShell / Header | Brand, concise educational affordance, consistent layout and navigation anchors. |
| SearchForm / UrlField / SearchBudget | Required inputs, validation states, budget, live constraints and Start. |
| RunHeader / StatusSummary / MetricStrip | Actual source-target titles, source/status, counters, cancellation and outcome. |
| LiveActivity / StackBreadcrumb | Authoritative current activity and bounded active stack; event history stays in backend records and feeds graph state without a visible history panel. |
| ExplorationTree / ArticleNode / ReferenceNode / TreeControls | Bounded React Flow tree, actual node statuses, collapsed groups, selection and focus. |
| NodeInspector / LinkOptionList | Full-screen recorded article metadata, observed outgoing option counts, ordered options, context, provenance and available Guided rationale; opened from a visible tree node without a permanent panel. |
| NavigationPath / PathStep | Separate ordered clickable hierarchy, exact observed labels/hrefs, redirect details, source and target. |
| StateNotice / EmptyState / ErrorSummary | Clear truthful status and partial-result/error messaging. |
| Shared controls | Buttons, links, inputs, status labels, pagination, focus treatment and surface styles. |

Components consume shared application contracts. They do not implement graph traversal or direct Wikipedia requests in the browser. Approved architecture owns data access and lifecycle. Reusable design tokens and components should prevent inconsistent node colors, copy or metrics across screens.

## 12. Original design acceptance checklist and later amendments

The staged items below describe the approved baseline at initial implementation. UI Modules 1–4 later supersede the inspector, mode, theme and bounded path-visualization details; the current behavior is specified in §§17–20 and status is recorded in TASKS.md/MEMORY.md.

- [ ] Initial screen requires both empty-on-load source and destination URL fields; no source-only mode, default submitted URLs or premature Start.
- [ ] User can clearly distinguish article budget usage, path clicks, unique visits and backtracks.
- [ ] Live graph/metrics represent actual backend events, real current state and data-source status.
- [ ] The current tree presents the first bounded window of recorded first-visit branches and actual path nodes, without inventing duplicate visits. Complete records remain available through the backend API; additional UI paging is deferred.
- [x] Visible graph nodes display observed outgoing option counts separately from visited children. Full option inspection, including unknown/partial status, is available in the Module 3 full-screen inspector.
- [x] The permanent inspector, visible article list and history panel are absent. Selecting any visible node opens the full-screen article inspector using stored records and APIs.
- [ ] Successful path highlighting does not hide other recorded branches.
- [ ] The separate linear hierarchy shows source, every intermediate article and destination, exact captured link labels/URLs/contexts and truthful path click count. It contains no backtracking.
- [ ] Multiple-route test shows the first DFS route, even if a shorter route exists; no “shortest” or “only route” label.
- [ ] Zero-click, invalid, limit, exhaustive, incomplete, cancelled, reconnecting and expired states communicate accurate status and preserve the relevant recorded result.
- [ ] The graph renders a bounded first window of at most 100 nodes; the backend retains complete tree/history records. Deep path presentation remains paged and no full graph is rendered.
- [ ] Desktop and mobile widths have no unwanted horizontal page overflow, clipping or overlapping controls; keyboard and reduced-motion behavior pass checks.
- [ ] Text, states, focus and essential graph marks pass contrast/accessibility review; no meaning is color-only.
- [x] Runtime retrieval uses memory and source-aware SQLite caches, optional local Kiwix and protected Live Wikipedia fallback. Internal fixture providers are reachable only through automated test injection and never through the frontend or public API.
- [ ] UI implements PRD v1.6 and architecture contracts without adding BFS, source-only exploration, login, persistent history or unapproved controls.

## 13. Approved design decisions and change control

The project owner explicitly approved adaptive light/dark theme, vertical result arrangement and animated traversal. The remaining design baseline is retained as drafted.

| Decision | Approved design |
|---|---|
| Overall visual style | Minimal graph-first developer workspace that automatically adapts to system light/dark preference. |
| Result arrangement | Full-width top-down branching exploration tree, then a separate full-width vertical exact path; retain the path jump link. No visible side inspector, article list or history panel in Module 1. |
| Node interaction | Select accessible graph nodes, pan/zoom, follow current article, and focus source/current/found path. Retain option inspection state for the Module 3 view. |
| Traversal animation | Event-driven animated visits and brief labelled amber DFS return cues; ordered history remains in backend records and the existing API, without a visible history panel. |
| Exact path | Vertical source-to-destination rail with numbered actual click steps and observed hyperlink labels/URLs. |

This is the approved version 1.0 design baseline. The implementation must preserve these choices and satisfy the approved PRD and architecture. Dimensions, timing and color tokens may be refined for measured responsiveness and accessibility without changing the approved experience. Any material design or scope change requires owner approval and documentation in affected files. Exact implementation details and task order follow in RULES.md and TASKS.md. No application code has been written.

## 14. Design references

- Owner's first sketch: linear sequence of click links from source to destination.
- Owner's second sketch: branching graph/page options and backtracking.
- Earlier WikiPath animated conceptual preview (simulated data, not a production interface).
- React Flow accessibility guidance: https://reactflow.dev/learn/advanced-use/accessibility
- WCAG 2.2 contrast guidance: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum
- Reduced-motion media feature: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40media/prefers-reduced-motion

## 15. Performance Module 4 design record — relevance evidence

Guided DFS is the only supported traversal algorithm. The existing article option inspector retains original hyperlink order and displays each candidate's relevance priority rank, numeric score and available reasons (canonical destination match, exact title/label, title similarity, keyword overlap, label similarity and local context overlap). A rank is distinct from DOM `orderIndex`; no low-score option is hidden. Scores and reasons appear only when the stored option record includes relevance evidence. Guided DFS remains a stack-based traversal and does not guarantee the shortest path.

## 17. Owner-approved Module 1 interface restructuring

On 2026-12-22, the owner approved a staged interface update. This section supersedes the earlier visible inspector, text/tree-list and activity/history-panel layouts described above. The tree now uses the entire content width and a taller responsive canvas. The permanent inspector, accessible article list and visible traversal/backtracking history section are removed. Search controls, metrics, exact path, theme, responsive styling, React Flow, minimap, zoom/pan/focus controls and follow-current remain.

At the Module 1 checkpoint, graph-node buttons retained keyboard focus, article/depth/status accessible names and selected state. Selecting a node updated its selected ID and triggered the existing option request; the inspector remained hidden for the future Module 3 view. UI Module 3 later implemented the full-screen inspector, and UI Module 4 refined the key interaction. Backend tree/options/history and SSE contracts remained unchanged. Event processing and backtracking records drive graph states and return cues. The visible graph remains a first window of 100 nodes; the removed article list had provided a UI paging affordance, so deeper tree-window navigation remains deferred.

UI Module 2, Module 3 and Module 4 were later authorized and are complete; see §§18–20.

## 16. Module 5 final UI verification

The existing design was kept unchanged through final integration. Historical Playwright checks covered both then-supported traversal modes, fixture-backed progress/tree/path rendering, relevance explanation, light/dark themes, mobile layout, reduced motion, zero-click and budget outcomes, cancellation and restart. UI Module 4 later removed Strict DFS and the mode selector. Source and snapshot labels remain driven by recorded article/link provenance.

## 18. Owner-approved UI Module 2 — exploration tree and theme

Use the finalized top-down hierarchical exploration tree with oval article nodes and dashed smooth Bézier parent/child edges. Preserve original first-visit sibling ordering. Do not add a competing tree design, visible inspector, article list, or history panel. The canvas continues to display only the existing first 100 recorded nodes; it does not silently page or change the cap.

Live node entry is a brief eased fade/translate/scale cue. Actual forward edges and recorded DFS returns use short dashed-stroke travel cues; the return is labelled “DFS return” and is not a reverse Wikipedia link. Source, destination, current, visited, failed and backtracked states have separate text labels and status colors. Selecting a node adds a focus ring while preserving its traversal-state fill. Reduced-motion settings remove animation without delaying or changing backend events.

Dark is the default theme. The header offers an accessible Light theme/Dark theme toggle; explicit selection is persisted under `localStorage['wikipath-theme']` and restored on reload. The OS color preference does not override it. Shared semantic tokens adapt page and panel surfaces, inputs, status/outcome cards, React Flow canvas, oval nodes, Bézier edges, minimap, controls, attribution and background dots. Switching themes preserves the active search, current selection, exact path, counters and viewport state.

Verification uses deterministic fixture-backed Playwright journeys for both themes, localStorage reload persistence, contrast, React Flow surfaces and controls, node selection, retained path/statistics, reduced motion and mobile layout. The existing synthetic 100,000-node fixture verifies that only 100 nodes are positioned; the measured isolated layout case took 26 ms. The deep tree has no visible window navigation; remaining evidence is available from existing paged APIs.

## 19. Owner-approved UI Module 3 — full-screen article inspector

### Interaction and state

- Selecting a visible oval article node with a pointer or native Enter/Space activation opens a full-viewport inspector. The main result tree and current run stay mounted underneath; the inspector is not a permanent panel or a new page.
- When opened, capture the React Flow `x`, `y`, and `zoom` plus the initiating article button. Freeze any active viewport animation and turn follow-current off for this manual inspection. On close, first allow layout/scroll restoration to settle, restore the captured viewport with no animation, then restore focus to the initiating node.
- The close button has an accessible name. Escape closes the dialog. Move initial focus to Close, trap Tab and Shift+Tab inside the dialog, set the underlying application inert, and contain inspector scrolling. Do not close when the user clicks article links.
- Changing the inspected article through a recorded parent/child relationship keeps the inspector open, resets only that article's option query/filter/page, and reads that node's existing options.

### Information and option list

- Show canonical title and URL, a direct Open on Wikipedia link, traversal depth/status, parent, observed hyperlink count, visited-child count, extraction state, article and observation source, and snapshot where available.
- Show parent-child relationships only from recorded parent IDs. Relationship controls can select another node already present in the loaded tree. If a referenced parent or child is outside the first 100 loaded nodes, explain the window boundary instead of inventing details. Keep incoming option identity factual; do not fabricate an observed label.
- Read options from the existing cursor-paged run endpoint. Preserve `orderIndex` for default display and append pages without reordering. The initial view renders five options per page; cursor requests continue when the user reaches the next stored page.
- Search labels, target references, known loaded target titles and context. Search and status filtering request remaining pages from the run record so a match is not missed after page one. These are same-origin recorded-data reads, not Wikipedia requests. Visited means `child_visit` or `already_visited`; the actual backend status remains visible beside the plain-language visited/not-visited indicator.
- Render Guided rank, score and reasons only when the selected run is Guided and its option record contains `relevance`. Never synthesize unavailable scores or target identities. Explain unavailable or partial extraction accurately.
- Provide loading, retryable error, no-observation/empty, and no-search-match states. Preserve query, filter, and displayed page during SSE/tree refreshes. A refresh may update recorded option states but must not pause or change DFS.

### Responsive and theme behavior

Use a full-height themed surface, sticky header and scrollable content with a restrained max-width information area. Stack article and relationship cards on narrow viewports; keep fields and option evidence readable without horizontal overflow. Reuse existing semantic theme tokens, focus styling and reduced-motion preferences. The inspector must retain contrast and keyboard access in both light and dark modes.

Verification: deterministic E2E fixtures cover mouse and keyboard opening, Escape and button close, focus trap and restoration, viewport/zoom restoration, accurate article and relationship data, option order and backend pagination, cross-page search, visited filters, both themes, active traversal updates and no direct Wikipedia request. The fixture API and Vite app use dedicated ports with Playwright reuse disabled; if either port is occupied, startup fails instead of attaching to an unrelated app. The 100-node canvas cap and oval/Bézier tree remain unchanged.

## 20. Owner-approved UI Module 4 — Guided DFS only and traversal visualization

The search form contains no traversal-mode selector. A concise explanation states that Guided DFS scores observed links, remains depth-first, and does not guarantee the shortest path. The run header consistently identifies Guided DFS. The frontend omits `traversalMode` from start requests, and shared contracts reject the obsolete field.

Preserve the finalized oval articles, dashed smooth Bézier edges, top-to-bottom hierarchy, full-width canvas and both themes. The current node uses its recorded active state; `node_entered` adds a brief node cue and current-colored dashed edge travel animation. A real `branch_returned` event creates a distinct dashed amber parent-return cue labelled “DFS return”; it never creates a reverse Wikipedia edge. Visited, backtracked, failed, destination-found and successful-path states use distinct text and visual styling. Reduced-motion settings disable movement without delaying or changing traversal events.

Path highlighting comes only from the stored exact navigation path's source, option IDs and next article identities. It does not infer a route from graph adjacency. Explored branches outside the exact route remain visible inside the existing 100-node cap. The interface identifies how many route articles are outside that canvas window and says that only visible recorded path steps are highlighted. The separate full-screen inspector remains openable during traversal and shows the recorded Guided priority score and reasons without affecting run or theme state.

## 21. Owner-approved UI Module 5 — scalable tree and inspector

This amendment supersedes earlier UI design statements that cap the tree at 100 nodes. The canvas initially loads up to 200 recorded articles and provides a visible next-page action and loaded/total count until all recorded tree pages are accessible. React Flow renders viewport-visible nodes and connected edges from the loaded pages. The interface labels records not yet loaded. Searching article titles covers loaded records and says when additional pages must be loaded. A destination action progressively loads recorded tree pages until the canonical destination node is available and centers that node. The exact path is an independently paged record and remains complete regardless of canvas loading; highlighted edges require the exact recorded option ID and both loaded endpoint nodes.

Positions are fixed at first layout: each article stays in its assigned depth lane and first-visit lane when more pages arrive. Keep the finalized oval nodes, dashed smooth Bézier edges, top-down hierarchy, full-width canvas, themes, follow-current and viewport controls. Do not trade accessibility or reduced-motion support for rendering speed. Article nodes use a single native button as the keyboard focus target; the surrounding React Flow node wrapper is not a second tab stop.

Inspector searches fetch and scan stored option pages with abortable same-origin requests. Each page is discarded after inspection unless it contributes to the bounded current result batch. Preserve source extraction order, status filtering and recorded Guided ranks/reasons. The inspector never initiates an external article fetch. Performance figures and browser limitations are in [PERFORMANCE.md](PERFORMANCE.md).
