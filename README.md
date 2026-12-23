# WikiPath

A local-first educational English Wikipedia graph explorer using Guided DFS as its only traversal algorithm. It ranks observed candidate links using lightweight local relevance evidence while remaining a stack-based depth-first traversal with cycle prevention and backtracking. It does not guarantee the shortest path. When configured, searches read the local Kiwix dataset first and use protected Live Wikipedia fallback for unavailable pages. The app displays real traversal progress, the DFS tree, exact path, and the source of each article and link observation. Deterministic fixture providers remain available to automated tests only.

The results tree uses oval article nodes, dashed smooth Bézier edges and the observed hierarchical DFS order. The canvas loads recorded articles in pages of 200 and shows how many remain; use **Load next recorded articles** to continue through the complete tree. Only viewport-visible React Flow nodes are mounted. Search the currently loaded article titles or choose **Jump to destination** to load and focus the recorded target. A successful exact path remains fully available below the canvas, including routes longer than 100 articles. Select a loaded node to open its full-screen article inspector. It shows recorded article and link evidence, preserves the running search, and does not fetch Wikipedia pages for inspection. The inspector closes with its Close button or Escape and returns focus and the previous tree viewport. Dark theme is the default; use the header theme button to switch to light mode. Your choice is saved in browser local storage and is independent of the operating-system color preference.

## Requirements

- Node.js 24.x and npm 11.x (see the [official Node.js downloads](https://nodejs.org/en/download)).
- A checkout with the committed `package-lock.json`.
- Optional: the existing English Wikipedia ZIM archive and `kiwix-serve`, stored outside this repository.

## Setup

From the repository root, install the locked dependencies. If there is no `.env`, copy the sample; keep an existing local `.env` and set only the values you need:

```sh
npm ci
test -f .env || cp .env.example .env
npm run dev
```

Open **http://127.0.0.1:5173**. The API listens on `http://127.0.0.1:3001`; Vite proxies `/api` to it. Guided DFS is the only available traversal algorithm; both URL fields start empty and require an explicit Start search action.

### Environment configuration

| Variable                           | Default                                                      | Purpose                                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `HOST`                             | `127.0.0.1`                                                  | Local API bind address. Keep loopback for this MVP.                                                                                           |
| `PORT`                             | `3001`                                                       | API and built-app port.                                                                                                                       |
| `WIKIPATH_WIKIMEDIA_LIVE`          | `false`                                                      | Enables protected Live Wikipedia retrieval when set to `true`.                                                                                |
| `WIKIPATH_WIKIMEDIA_CONTACT`       | empty                                                        | Required email/contact for the descriptive Wikimedia User-Agent when Live is enabled. Keep the real value in ignored `.env`; never commit it. |
| `WIKIPATH_ARTICLE_CACHE_DB_PATH`   | `~/WikiPathData/database/graph.sqlite`                       | External SQLite article cache location.                                                                                                       |
| `WIKIPATH_ARTICLE_CACHE_MAX_BYTES` | `1073741824`                                                 | SQLite cache size ceiling (1 GiB).                                                                                                            |
| `WIKIPATH_ARTICLE_CACHE_TTL_MS`    | `86400000`                                                   | Cache freshness period (24 hours).                                                                                                            |
| `WIKIPATH_KIWIX_ENABLED`           | `false`                                                      | Enables the local archive stage when set to `true`.                                                                                           |
| `WIKIPATH_KIWIX_BASE_URL`          | `http://127.0.0.1:8179`                                      | Loopback-only Kiwix service address.                                                                                                          |
| `WIKIPATH_KIWIX_BOOK_NAME`         | `wikipedia_en_computer_nopic_2026-12`                        | Kiwix book name served by `kiwix-serve`.                                                                                                      |
| `WIKIPATH_KIWIX_ZIM_PATH`          | `~/WikiPathData/zim/wikipedia_en_computer_nopic_2026-12.zim` | Existing ZIM archive path outside Git.                                                                                                        |

The provider pipeline is memory cache → source-scoped SQLite cache → Kiwix when enabled → protected Live Wikipedia fallback when enabled. Live requests remain disabled unless explicitly enabled with a contact address. Kiwix alone can be used without internet; an unavailable Kiwix service or missing local page falls back to Live only if Live is enabled. Restart the backend after configuration changes. API limits are enforced in code and are not environment switches.

To serve the built frontend and API from one Express origin on loopback:

```sh
npm run build
npm start
```

Open **http://127.0.0.1:3001**. Set `HOST` and `PORT` in the ignored `.env` to change the local bind address and port. The production frontend uses same-origin `/api` calls; no separate Vite process is needed.

Select **Cancel search** during an active run to stop it and retain its partial evidence. Select a visible tree article to inspect its recorded details, parent/children and observed links; link search and status filters use the saved run records. Follow the separate exact navigation path if DFS found the destination. **Search again** returns to the form and keeps the entered URLs editable.

## Backend API

Initialize the anonymous browser session with `GET /api/session` and retain its cookie. Start a run with a same-origin `POST /api/runs` containing both article URLs and the article budget:

```json
{
  "sourceUrl": "https://en.wikipedia.org/wiki/Source",
  "targetUrl": "https://en.wikipedia.org/wiki/Destination",
  "maxArticles": 1000
}
```

The compatibility request field `provider` accepts only the literal `live`; it is not a runtime source selector. Runtime retrieval follows backend configuration. An explicit `fixture` value or any unknown provider value is rejected. The API returns `202` and a job ID. Read `GET /api/runs/:jobId` for status, `/tree`, `/nodes/:nodeId/options`, `/history`, and `/path` for bounded, paged recorded results. Subscribe to `/events` for ordered Server-Sent Events; reconnect with the `Last-Event-ID` header. Cancel with same-origin `POST /api/runs/:jobId/cancel`. Keep the session cookie on every request. Mutation requests require a matching local `Origin` header.

Live requests remain disabled until the backend has a valid `WIKIPATH_WIKIMEDIA_CONTACT` and `WIKIPATH_WIKIMEDIA_LIVE=true` in the ignored root `.env`; restart the backend after changing them. When both Kiwix and Live are enabled, each source lookup checks memory and its own SQLite namespace, then tries Kiwix, then the protected Live provider. Kiwix is disabled unless `WIKIPATH_KIWIX_ENABLED=true` and the configured ZIM file is present. The Kiwix HTTP service must run on loopback; a missing page, unavailable service or failed extraction falls back to Live when Live is enabled. With Live disabled, an unavailable local article produces an incomplete search rather than a false unreachable result. The form reports the active source configuration and Live limits: one active run, at most 100 API requests per run, one request at a time, at least one second between requests, a 15-second request timeout, a three-minute run cap, bounded responses, retries and bounded article caches. The article budget does not grant permission to make that many Wikipedia requests. Keep real runs small; deterministic fixture graphs are used by automated tests.

The default article budget is 1,000 (allowed range 1–100,000). The separate in-memory run store retains at most 20 jobs, up to 8 MB per run and 32 MB total; collection pages are capped at 200 records. Completed runs expire after one hour and run history is cleared on restart. Article identities, redirects and complete ordered link observations may persist in the optional SQLite cache; they expire after 24 hours by default and are shown as cached historical data. A resource cap can stop a search as incomplete while preserving retained evidence. The 100,000-node budget is algorithm-tested with fixtures; it is not a promise that a full-size result fits in the interactive store or that large live crawls are appropriate.

Guided DFS prioritizes candidates using the destination and observed title, label and local context. It records a score and exploration rank separately from each link's original position. Exact destination titles still require the normal canonical identity check. Guided search explores one branch at a time, keeps backtracking and does not promise the shortest path. Requests containing the removed `traversalMode` field, including `strict`, are rejected as invalid input. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#14-guided-dfs-runtime-contract) for the scoring formula and [docs/PERFORMANCE.md](docs/PERFORMANCE.md) for the historical comparison and current limits.

### Persistent article cache

When either runtime source is enabled, the backend opens a bounded SQLite cache at `~/WikiPathData/database/graph.sqlite`. It defaults to 1 GiB and a 24-hour freshness window. Configure it with `WIKIPATH_ARTICLE_CACHE_DB_PATH`, `WIKIPATH_ARTICLE_CACHE_MAX_BYTES` and `WIKIPATH_ARTICLE_CACHE_TTL_MS` in the ignored root `.env`. Live Wikipedia and Kiwix observations use separate source keys; Kiwix rows are versioned by the SHA-256 of the configured ZIM. The database stores canonical article identities, redirect aliases, source/snapshot provenance, revision/retrieval metadata and complete ordered link evidence. Failed or partial article extractions are not saved as complete data.

The cache stops writing when its budget is reached or when a write would leave less than 25 GiB of free disk space. Cache initialization or write failure does not interrupt a search; the bounded in-memory cache and existing request scheduler remain in effect. The database is not in Git and does not persist runs, SSE events or paths. To clear cached article data, stop the backend and remove `~/WikiPathData/database/graph.sqlite` and any matching `graph.sqlite-journal`, `graph.sqlite-wal` or `graph.sqlite-shm` sidecars. This cleanup does not touch the Kiwix ZIM archive.

Wikimedia requires an identifying User-Agent, considerate serial API use, obedience to throttling and applicable content-license terms. Reusing Wikimedia material may have per-page attribution/license requirements; WikiPath keeps local traversal evidence and links to source articles rather than offering a content export. Review the [Wikimedia API Usage Guidelines](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_API_Usage_Guidelines/en), [MediaWiki API etiquette](https://www.mediawiki.org/wiki/API:Etiquette), and [Wikimedia API access policy](https://www.mediawiki.org/wiki/Wikimedia_APIs/Access_policy) before changing access or reuse behavior. Keep live searches user-initiated and small; use a suitable approved data source for scale.

## Core local release verification (2026-12-20)

- `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run build`, and `git diff --check` passed. Unit/API: 16 files, 93 tests. Playwright: 5 browser journeys, including cancellation, true backtrack history, exact path, budget-limited search, responsive layout, contrast and reduced motion.
- The deterministic 100,000-article deep chain found the target at depth 99,999 with 99,999 exact clicks in 2.26 seconds. The measured process RSS increase was 448.7 MiB for the fully materialized algorithm result (300,000 events). The UI layout test received a synthetic 100,000-node list and laid out only the 100-node canvas window in 37 ms. A 10,000-option root stored 3,106,769 bytes and returned the configured 200-option page under the 8 MB per-run cap. Stress tests used no live network.
- Live Wikipedia: the bounded `Earth` → `Planet Earth (disambiguation)` run returned `found`, two visits, one observed click (`Planet Earth (disambiguation)` at its recorded canonical URL), 693 source options and 4 API requests in 4.25 seconds. The task example `Film` → `Marvel Comics` used a one-article budget and truthfully returned `limit_reached` after one visit, 456 observed options and 4 API requests in 4.04 seconds; no route was claimed. Both runs respected a 100-request cap, 1-second minimum spacing, one active live run, 15-second request timeout and 180-second run cap.
- At release, a clean temporary copy passed `npm ci`, `npm run build`, and a production same-origin Chromium fixture-backed test search with live mode disabled. The current runtime no longer exposes fixture searches; fixture providers are injected by automated tests only.

### Reviewed dependency and build notices

On 2026-12-20, `npm audit` reported four moderate advisories in the Cheerio → `cheerio-select` → `css-select` → `css-what` chain and one low `esbuild` advisory; there were no high or critical findings. The `css-what` advisories concern untrusted selector parse/serialization input. WikiPath uses fixed selectors and does not pass user-controlled selectors or serialized selector output into CSS. npm's suggested Cheerio remediation is a major downgrade to 0.22.0, so no compatibility-breaking change was applied. The `esbuild` notice is for its Windows development server; release serving uses Express, and this verification ran on macOS. Recheck these advisories before Windows development or dependency upgrades: [css-what advisories](https://github.com/advisories/GHSA-4x64-245j-54h4), [parser stack overflow](https://github.com/advisories/GHSA-2xp8-p559-r942), [serializer stack overflow](https://github.com/advisories/GHSA-9j36-46c5-8qff), [esbuild advisory](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr).

The production JavaScript bundle is 530.45 kB minified (165.86 kB gzip), above Vite's 500 kB warning threshold. The local MVP remains usable; no code-splitting or dependency change was made solely to silence the warning. Vite also reports two third-party Zod annotation notices and removes those comments from the bundle.

## Final performance-module integration verification (2026-12-22; historical)

- `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (**20 files / 151 tests**), `npm run test:e2e` (**7 Playwright tests**), `npm run build`, and `git diff --check` passed.
- Historical Module 5 compared both traversal modes using Kiwix-only and hybrid retrieval, 100-article budgets and an eight-API-request cap. The current application runs Guided DFS only. In that historical sample, Guided found 5/8 hybrid sample routes and Strict 0/8; the local-only archive resolved both inputs for 1/8 pairs. See [docs/PERFORMANCE.md](docs/PERFORMANCE.md) for per-pair outcomes, canonical IDs, request counts and independently verified path evidence. These are bounded results from one current Wikipedia observation and one computer-focused ZIM.
- The documented built-app command (`npm start`) was smoke-tested on loopback with both providers disabled; `/api/health` returned `ok` and the homepage returned HTTP 200. Live retrieval was not part of this production-start smoke test.
- The bundle remains 536.49 kB minified (167.37 kB gzip). No chunking was applied because it would not reduce total JavaScript and no measured benefit justified added complexity. Two upstream Zod annotation notices remain. The app is ready for local use; public deployment is not verified or approved.
- Module 4 is `2d9cbef`; Module 5 final integration is `fa944c3`. The verified feature branch was fast-forwarded into `main`, and both branches are preserved on origin. No public deployment was made.

## Quality checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Browser tests use Playwright. Install its Chromium runtime once with `npm run test:e2e:install`, then run `npm run test:e2e`. Fixture-only E2E servers use dedicated loopback ports 3103 and 5179 with reuse of existing servers disabled; an occupied port causes the test setup to fail safely.

Run the optional large-tree and high-degree inspector fixture benchmark with `npm run test:e2e:performance`. It uses isolated API/web ports 3104 and 5181, blocks external Wikipedia requests, and repeats the 100, 500, 1,000 and 5,000 article cases three times. It does not use the configured ZIM or live providers.

The full UI Module 3 verification passed formatting, Markdown formatting, lint, typecheck, 151 unit/integration tests, 11 Playwright journeys, production build, and `git diff --check`. Its deterministic inspector fixtures made no Wikipedia requests. The build still reports Vite's existing 500 kB chunk-size warning; the inspector change was not split into a separate chunk.

## Kiwix setup

Kiwix is optional and disabled by default. Install the platform-matched `kiwix-serve` executable from the [official Kiwix tools releases](https://github.com/kiwix/kiwix-tools/releases); keep the executable and ZIM under a user-owned data directory such as `~/WikiPathData/metadata/kiwix-tools` and `~/WikiPathData/zim`. Do not put either in the repository. This setup uses the existing computer-focused ZIM and does not require downloading a dataset. Its content is not all of Wikipedia.

Set `WIKIPATH_KIWIX_ENABLED=true`, `WIKIPATH_KIWIX_BASE_URL`, `WIKIPATH_KIWIX_BOOK_NAME` and `WIKIPATH_KIWIX_ZIM_PATH` in the ignored root `.env`. The backend checks the ZIM file and uses its SHA-256 as the snapshot version. Start `kiwix-serve` on loopback in one terminal, with the same archive and book name:

```sh
"$HOME/WikiPathData/metadata/kiwix-tools/kiwix-serve" \
  --address=127.0.0.1 --port=8179 --threads=1 \
  "$HOME/WikiPathData/zim/wikipedia_en_computer_nopic_2026-12.zim"
```

Restart the backend after changing the environment. Kiwix coverage depends on the installed archive; this computer-focused dataset is not all of Wikipedia. The provider uses local HEAD requests for link identity checks and downloads/extracts full HTML only when DFS visits an article. It preserves ordered link evidence from the selected source, but the ZIM's observations can differ from current Live Wikipedia revisions and link ordering. Source and snapshot labels make that provenance visible.

## Deployment requirements

The verified deployment shape is a local, single-user process bound to loopback. For a production-mode local run, build and start the same-origin Express app with `npm run build && npm start`, then open `http://127.0.0.1:3001`. Keep `.env`, SQLite files and sidecars, ZIM archives, and Kiwix tools outside Git. The cache write policy stops before its configured limit or when a write would leave less than 25 GiB free; clearing the database is a manual operation documented above. Public hosting is not an approved or verified deployment target: it needs separate authentication, abuse/rate controls, operational monitoring, Wikimedia policy/licensing review and owner approval.

See [docs/PERFORMANCE.md](docs/PERFORMANCE.md) for measured retrieval and traversal results, the UI Module 5 tree/inspector benchmarks, archive coverage, bundle composition and limitations. All live benchmarks use the configured Wikimedia scheduler and its existing request safeguards.

No public deployment or persistent run history is part of this MVP. Keep the service bound to loopback; run history remains in memory and clears on restart, while the optional article cache persists outside the repository.
