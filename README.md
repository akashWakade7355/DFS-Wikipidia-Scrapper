# WikiPath

A local-first educational English Wikipedia graph explorer using Strict DFS or Guided DFS. Strict DFS is selected by default and preserves original link order; Guided DFS ranks observed candidate links using lightweight local relevance evidence while remaining a stack-based depth-first traversal. It does not guarantee the shortest path. When configured, searches read the local Kiwix dataset first and use protected Live Wikipedia fallback for unavailable pages. The app displays real traversal progress, the DFS tree, exact path, and the source of each article and link observation. Deterministic fixture providers remain available to automated tests only.

## Requirements

- Node.js 24.x
- npm 11.x

## Setup

```sh
npm ci
npm run dev
```

If you do not already have a root `.env`, copy `.env.example` to `.env`; preserve an existing local `.env`. Open the application at **http://127.0.0.1:5173**. The API listens on `http://127.0.0.1:3001`; Vite proxies `/api` to the API. The form offers Strict DFS (default) and Guided DFS traversal modes. Both URL fields start empty and require an explicit Start search action.

To serve the built frontend and API from one Express origin on loopback:

```sh
npm run build
npm start
```

Open **http://127.0.0.1:3001**. Set `HOST` and `PORT` in the ignored `.env` to change the local bind address and port. The production frontend uses same-origin `/api` calls; no separate Vite process is needed.

Select **Cancel search** during an active run to stop it and retain its partial evidence. When a run ends, inspect the bounded tree and article options, then follow the separate exact navigation path if DFS found the destination. **Search again** returns to the form and keeps the entered URLs editable.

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

Guided DFS prioritizes candidates using the destination and observed title, label and local context. It records a score and exploration rank separately from each link's original position. Exact destination titles still require the normal canonical identity check. Guided search explores one branch at a time, keeps backtracking and does not promise the shortest path. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#14-owner-approved-module-4-traversal-design) for the scoring formula and [docs/PERFORMANCE.md](docs/PERFORMANCE.md) for the measured sample and limits.

### Persistent article cache

When either runtime source is enabled, the backend opens a bounded SQLite cache at `~/WikiPathData/database/graph.sqlite`. It defaults to 1 GiB and a 24-hour freshness window. Configure it with `WIKIPATH_ARTICLE_CACHE_DB_PATH`, `WIKIPATH_ARTICLE_CACHE_MAX_BYTES` and `WIKIPATH_ARTICLE_CACHE_TTL_MS` in the ignored root `.env`. Live Wikipedia and Kiwix observations use separate source keys; Kiwix rows are versioned by the SHA-256 of the configured ZIM. The database stores canonical article identities, redirect aliases, source/snapshot provenance, revision/retrieval metadata and complete ordered link evidence. Failed or partial article extractions are not saved as complete data.

The cache stops writing when its budget is reached or when a write would leave less than 25 GiB of free disk space. Cache initialization or write failure does not interrupt a search; the bounded in-memory cache and existing request scheduler remain in effect. The database is not in Git and does not persist runs, SSE events or paths. To clear cached article data, stop the backend and remove `~/WikiPathData/database/graph.sqlite` and any matching `graph.sqlite-journal`, `graph.sqlite-wal` or `graph.sqlite-shm` sidecars. This cleanup does not touch the Kiwix ZIM archive.

Wikimedia requires an identifying User-Agent, considerate serial API use, obedience to throttling and applicable content-license terms. Reusing Wikimedia material may have per-page attribution/license requirements; WikiPath keeps local traversal evidence and links to source articles rather than offering a content export. Review the [Wikimedia API Usage Guidelines](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_API_Usage_Guidelines/en), [MediaWiki API etiquette](https://www.mediawiki.org/wiki/API:Etiquette), and [Wikimedia API access policy](https://www.mediawiki.org/wiki/Wikimedia_APIs/Access_policy) before changing access or reuse behavior. Keep live searches user-initiated and small; use a suitable approved data source for scale.

## Final verification (2026-12-20)

- `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run build`, and `git diff --check` passed. Unit/API: 16 files, 93 tests. Playwright: 5 browser journeys, including cancellation, true backtrack history, exact path, budget-limited search, responsive layout, contrast and reduced motion.
- The deterministic 100,000-article deep chain found the target at depth 99,999 with 99,999 exact clicks in 2.26 seconds. The measured process RSS increase was 448.7 MiB for the fully materialized algorithm result (300,000 events). The UI layout test received a synthetic 100,000-node list and laid out only the 100-node canvas window in 37 ms. A 10,000-option root stored 3,106,769 bytes and returned the configured 200-option page under the 8 MB per-run cap. Stress tests used no live network.
- Live Wikipedia: the bounded `Earth` → `Planet Earth (disambiguation)` run returned `found`, two visits, one observed click (`Planet Earth (disambiguation)` at its recorded canonical URL), 693 source options and 4 API requests in 4.25 seconds. The task example `Film` → `Marvel Comics` used a one-article budget and truthfully returned `limit_reached` after one visit, 456 observed options and 4 API requests in 4.04 seconds; no route was claimed. Both runs respected a 100-request cap, 1-second minimum spacing, one active live run, 15-second request timeout and 180-second run cap.
- At release, a clean temporary copy passed `npm ci`, `npm run build`, and a production same-origin Chromium fixture-backed test search with live mode disabled. The current runtime no longer exposes fixture searches; fixture providers are injected by automated tests only.

### Reviewed dependency and build notices

On 2026-12-20, `npm audit` reported four moderate advisories in the Cheerio → `cheerio-select` → `css-select` → `css-what` chain and one low `esbuild` advisory; there were no high or critical findings. The `css-what` advisories concern untrusted selector parse/serialization input. WikiPath uses fixed selectors and does not pass user-controlled selectors or serialized selector output into CSS. npm's suggested Cheerio remediation is a major downgrade to 0.22.0, so no compatibility-breaking change was applied. The `esbuild` notice is for its Windows development server; release serving uses Express, and this verification ran on macOS. Recheck these advisories before Windows development or dependency upgrades: [css-what advisories](https://github.com/advisories/GHSA-4x64-245j-54h4), [parser stack overflow](https://github.com/advisories/GHSA-2xp8-p559-r942), [serializer stack overflow](https://github.com/advisories/GHSA-9j36-46c5-8qff), [esbuild advisory](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr).

The production JavaScript bundle is 530.45 kB minified (165.86 kB gzip), above Vite's 500 kB warning threshold. The local MVP remains usable; no code-splitting or dependency change was made solely to silence the warning. Vite also reports two third-party Zod annotation notices and removes those comments from the bundle.

## Quality checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Browser tests use Playwright. Install its Chromium runtime once with `npm run test:e2e:install`, then run `npm run test:e2e`.

## Kiwix setup

The existing ZIM, SQLite database and native Kiwix tools must stay outside the repository. Set `WIKIPATH_KIWIX_ENABLED=true`, `WIKIPATH_KIWIX_BASE_URL`, `WIKIPATH_KIWIX_BOOK_NAME` and `WIKIPATH_KIWIX_ZIM_PATH` in the ignored root `.env`. The backend verifies the dataset file and uses its SHA-256 as the snapshot version. Start `kiwix-serve` on loopback with the same ZIM and book name, for example:

```sh
"$HOME/WikiPathData/metadata/kiwix-tools/kiwix-serve" \
  --address=127.0.0.1 --port=8179 --threads=1 \
  "$HOME/WikiPathData/zim/wikipedia_en_computer_nopic_2026-12.zim"
```

Restart the backend after changing the environment. Kiwix coverage depends on the installed archive; this computer-focused dataset is not all of Wikipedia. The provider uses local HEAD requests for link identity checks and downloads/extracts full HTML only when DFS visits an article. It preserves ordered link evidence from the selected source, but the ZIM's observations can differ from current Live Wikipedia revisions and link ordering. Source and snapshot labels make that provenance visible.

See [docs/PERFORMANCE.md](docs/PERFORMANCE.md) for the measured Module 2, Module 3, Module 3.1 and Module 4 results, archive size/hash, bounded traversal results and limitations. All live benchmarks use the configured Wikimedia scheduler and its existing request safeguards.

No public deployment or persistent run history is part of this MVP. Keep the service bound to loopback; run history remains in memory and clears on restart, while the optional article cache persists outside the repository.
