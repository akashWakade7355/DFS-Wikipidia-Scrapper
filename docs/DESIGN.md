# WikiPath — UI/UX Design Specification

| Field | Value |
|---|---|
| Document | DESIGN.md |
| Version | 1.3 |
| Status | Module 5 final UI verification passed; design preserved |
| Requirements baseline | PRD.md v1.5 |
| Technical baseline | ARCHITECTURE.md v1.5 |
| Scope | MVP: Strict or Guided source-to-destination DFS Path Finder |
| Visual direction | Adaptive light/dark, graph-first technical workspace with vertical results and event-driven traversal animation |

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

Approved adaptive appearance: follow the operating system's light/dark preference automatically, including changes while the app is open, without resetting the current run or selected article. Neither theme replaces meaningful text labels, edge styles or icons. Use Tailwind CSS backed by shared semantic design tokens. Theme-specific visual polish may be refined after accessibility/contrast tests.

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
| Brand / active | #1D4ED8 | #93C5FD | Primary button, active node and focus |
| Active surface | #EFF6FF | #203C64 | Active node or focus group |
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
- Radius: 8px controls and graph nodes, 12px main panels. One subtle border per structural panel; restrained shadow only where a floating overlay needs separation.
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
- Do not display a provider or fixture-demo selector. The traversal selector is separate. Identify the actual configured Kiwix/Live source provenance and show an actionable unavailable message if no runtime source can retrieve the requested input.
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
- Cycle/already-visited options remain visible in the inspector and may use a dotted reference connector or jump to the existing node if shown; they must not duplicate canonical nodes. Unresolved/failed reference options are similarly distinct.
- Show recorded first-visit tree branches that were later abandoned or exhausted; never hide them because the destination was found. Highlight the successful route with green forward connectors and path state without erasing other branch states.
- Exact backtracking chronology appears in the activity/history panel. A temporary amber dashed return indicator with arrowhead can visualize a recorded return from child to parent; label it “DFS return”, not a Wikipedia hyperlink. Do not treat it as a permanent reverse graph edge.

### 6.2 Article node component

Default node width approximately 175–220px, min height approximately 76px; responsive to label length within bounds. Compact mode may use shorter labels/width but must maintain legibility. Show:
- article title (up to two lines visually, full title in inspector and accessible name);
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
- Click or keyboard-select any visible article node to open its inspector. Selection does not fetch another Wikipedia page or change DFS order. Keep node dragging/edge creation disabled; positions are determined from recorded hierarchy.
- Expand/collapse recorded child groups with visible counts. Above the visible-node cap, show collapsed segments or load a bounded page of children; include navigation to source, current node or found destination when relevant. Do not send the full graph to React Flow simply to hide nodes.
- Provide a “Show found path” focus action after success, preserving access to the full recorded tree. If the path is too deep for one viewport, focus a bounded segment and preserve exact path access below. Fit refers to visible nodes, not the entire explored graph.
- A readable text/tree-list alternative supports keyboard/screen-reader inspection, preserving article order, counts, statuses and expandable children. Use the same data as the canvas, not a different search.
- Only display meaningful controls. Do not make graph coordinates or drag position part of stored traversal evidence.

### 6.5 Node inspector and branch history

On desktop, a right-hand inspector shares the graph card; on smaller screens it appears below the canvas with an explicit selected-article heading. Default is current during live search and root or last selected after completion.

```text
Selected article: Page 3
[Open Wikipedia article]  Canonical identity / source info
State: Visited
Observed options: 5      Visited children: 2
──────────────────────────────────────────
#  Recorded link text    Target       Status
1  Link to Page 6        Page 6       Visited
2  Link to Page 7        Page 7       Backtracked
3  Link to Page 8        Page 8       Unvisited
4  Link to already seen  Page 1       Already visited
5  Another option        Page 9       Unvisited
──────────────────────────────────────────
[Previous]   Options 1–5 of 5   [Next]
```

List records in extraction order. Show full observed link text, actual safe URL, resolved target title or unresolved reference and status; offer expansion for section/occurrence context, redirect evidence and errors. Clearly distinguish count completeness. Never label an unexplored page as having no outgoing links. Clicking a link opens Wikipedia as a separate user action; inspecting its record makes no additional crawl request. Pagination uses the stored option data.

Display chronological traversal and backtrack events in a separate Activity section or inspector tab with sequence number, action, from/to article(s), reason and optional time. Recent events update live; the complete recorded ordered history remains inspectable after the run through pagination. No fabricated timestamps, automatic playback of unrecorded events or invented errors.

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

Both result sections are visible in the same page, with anchor/jump controls to reduce scrolling. The tree is given the widest view, with a side inspector on wide desktop screens; the exact navigation path is an independent full-width vertical section below it, not a hidden tab or tiny graph inspector. At narrower widths, stack the inspector under the tree and preserve the navigation path below the exploration area. This vertical arrangement is the approved MVP layout.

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
| Desktop >= 1100px | Full-width workspace with max content width ~1440px, tree canvas approximately 70% and inspector 30%; exact path full-width below. Header and metrics remain compact. |
| Tablet 768–1099px | Metrics in wrapping grid; tree full-width if side inspector would crowd the canvas; inspector stacked immediately below; path follows. |
| Mobile < 768px | Single-column configuration and results, two-column metric grid if readable, graph canvas with bounded viewport, explicit zoom/pan controls and text/tree-list alternative; inspector and vertical path stack below. |

Use responsive sizing, not fixed app widths. Long article labels wrap or truncate only with an accessible full-title alternative; URLs may wrap or use a copyable text treatment without creating horizontal page overflow. Graph panning is contained within its canvas. Use page scrolling for the workspace, no nested inaccessible scroll traps; a bounded option/history list may page. Canvas height initially ~440–560px desktop and ~320–420px mobile, subject to design QA; graph labels remain legible at normal zoom and the inspector supplies full text.

Accessibility target: WCAG 2.2 AA relevant to the MVP. Normal text should meet 4.5:1 contrast; large text and essential graphical/UI component boundaries should meet applicable 3:1 contrast requirements. Test actual palette pairs and rendered focus/hover/disabled/error states, not only token names. Maintain clear keyboard focus, native button/label semantics, logical order, meaningful aria labels and non-color status signals. Provide a keyboard-accessible tree/list alternative to canvas interactions, focusable node selection, readable status counts, and a skip/jump mechanism between major result sections. Use polite live announcements for meaningful run states and terminal outcomes; avoid announcing every visit in a long crawl. Respect prefers-reduced-motion.

## 11. Reusable UI components and responsibilities

| Component group | Responsibility |
|---|---|
| AppShell / Header | Brand, concise educational affordance, consistent layout and navigation anchors. |
| SearchForm / UrlField / SearchBudget | Required inputs, validation states, budget, live constraints and Start. |
| RunHeader / StatusSummary / MetricStrip | Actual source-target titles, source/status, counters, cancellation and outcome. |
| LiveActivity / StackBreadcrumb / EventHistory | Authoritative current activity, bounded active stack and retained ordered event pages. |
| ExplorationTree / ArticleNode / ReferenceNode / TreeControls | Bounded React Flow tree, actual node statuses, collapsed groups, selection and focus. |
| NodeInspector / LinkOptionList | Stored article metadata, observed outgoing option counts, ordered link options, context and branch status. |
| NavigationPath / PathStep | Separate ordered clickable hierarchy, exact observed labels/hrefs, redirect details, source and target. |
| StateNotice / EmptyState / ErrorSummary | Clear truthful status and partial-result/error messaging. |
| AccessibleTreeList | Equivalent keyboard/screen-reader-friendly tree inspection. |
| Shared controls | Buttons, links, inputs, status labels, pagination, focus treatment and surface styles. |

Components consume shared application contracts. They do not implement graph traversal or direct Wikipedia requests in the browser. Approved architecture owns data access and lifecycle. Reusable design tokens and components should prevent inconsistent node colors, copy or metrics across screens.

## 12. Design acceptance checklist

- [ ] Initial screen requires both empty-on-load source and destination URL fields; no source-only mode, default submitted URLs or premature Start.
- [ ] User can clearly distinguish article budget usage, path clicks, unique visits and backtracks.
- [ ] Live graph/metrics represent actual backend events, real current state and data-source status.
- [ ] The final tree contains all recorded first-visit branches through bounded inspection; visually differentiates pending, failed, skipped/cycle, visited and returned nodes/options without inventing duplicate visits.
- [ ] Each inspected page displays observed outgoing option count separately from actual visited children; unknown/partial counts are correctly labelled.
- [ ] User can inspect every recorded outgoing option and ordered backtrack event with the actual article/edge evidence; inspecting never triggers a new crawl.
- [ ] Successful path highlighting does not hide other recorded branches.
- [ ] The separate linear hierarchy shows source, every intermediate article and destination, exact captured link labels/URLs/contexts and truthful path click count. It contains no backtracking.
- [ ] Multiple-route test shows the first DFS route, even if a shorter route exists; no “shortest” or “only route” label.
- [ ] Zero-click, invalid, limit, exhaustive, incomplete, cancelled, reconnecting and expired states communicate accurate status and preserve the relevant recorded result.
- [ ] Long or wide trees and deep paths remain inspectable through bounded loading/pagination; no full-graph rendering.
- [ ] Desktop and mobile widths have no unwanted horizontal page overflow, clipping or overlapping controls; keyboard and reduced-motion behavior pass checks.
- [ ] Text, states, focus and essential graph marks pass contrast/accessibility review; no meaning is color-only.
- [ ] Runtime searches use Live Wikipedia only; internal mock/fixture providers are reachable only through automated test injection and never through the frontend or public API.
- [ ] UI implements PRD v1.4 and architecture contracts without adding BFS, source-only exploration, login, persistent history or unapproved controls.

## 13. Approved design decisions and change control

The project owner explicitly approved adaptive light/dark theme, vertical result arrangement and animated traversal. The remaining design baseline is retained as drafted.

| Decision | Approved design |
|---|---|
| Overall visual style | Minimal graph-first developer workspace that automatically adapts to system light/dark preference. |
| Result arrangement | Top-down branching exploration tree with side inspector on desktop, then a separate full-width vertical exact path below; jump links between both. Neither primary result is hidden in a tab. |
| Node interaction | Expand/collapse recorded branches, select node to inspect all outgoing options and status, pan/zoom, focus source/current/found path. |
| Traversal animation | Event-driven animated visits and brief labelled amber DFS return cues, with persistent ordered event history and an equivalent reduced-motion experience; no fake events or claim of a reverse hyperlink. |
| Exact path | Vertical source-to-destination rail with numbered actual click steps and observed hyperlink labels/URLs. |

This is the approved version 1.0 design baseline. The implementation must preserve these choices and satisfy the approved PRD and architecture. Dimensions, timing and color tokens may be refined for measured responsiveness and accessibility without changing the approved experience. Any material design or scope change requires owner approval and documentation in affected files. Exact implementation details and task order follow in RULES.md and TASKS.md. No application code has been written.

## 14. Design references

- Owner's first sketch: linear sequence of click links from source to destination.
- Owner's second sketch: branching graph/page options and backtracking.
- Earlier WikiPath animated conceptual preview (simulated data, not a production interface).
- React Flow accessibility guidance: https://reactflow.dev/learn/advanced-use/accessibility
- WCAG 2.2 contrast guidance: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum
- Reduced-motion media feature: https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40media/prefers-reduced-motion

## 15. Owner-approved Module 4 interface addition

The existing search form has a compact traversal-mode selector with **Strict DFS** selected by default and **Guided DFS** as the second option. The helper text says that guided mode prioritizes relevant observed links, remains depth-first and does not guarantee the shortest path. The selector does not alter the established responsive form layout or result arrangement.

In Guided mode the existing article option inspector retains original hyperlink order and displays each candidate's guided priority rank, numeric score and available reasons (canonical destination match, exact title/label, title similarity, keyword overlap, label similarity and local context overlap). A guided rank is distinct from DOM `orderIndex`; no low-score option is hidden. Strict mode communicates original-order traversal and does not show fabricated relevance evidence. The selected mode is visible in run results and uses the existing accessible labels, adaptive theme and responsive behavior.

## 16. Module 5 final UI verification

The existing design was kept unchanged through final integration. Playwright verified Strict and Guided mode, actual fixture-backed progress/tree/path rendering, guided priority explanation, light/dark theme adaptation, mobile layout and reduced-motion behavior, truthful zero-click and budget-limited outcomes, cancellation with retained partial results, and starting a new search after cancellation. Rendered source and snapshot labels remain driven by recorded article/link provenance; the live benchmark additionally verified that all five Guided-found paths matched their corresponding stored hyperlink options and source snapshot records. No source selector, unrelated UI control or second frontend traversal was added.
