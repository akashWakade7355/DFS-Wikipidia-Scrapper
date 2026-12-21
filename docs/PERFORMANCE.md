# WikiPath performance analysis and Kiwix prototype

**Date:** 2026-12-21
**Scope:** Owner-authorized Module 1 performance review and isolated local-data prototype. The production provider, public API, strict DFS, SSE flow and frontend were not switched to Kiwix.

## Current performance profile

The live path resolves article titles through MediaWiki's fixed Action API endpoint, then requests rendered article HTML and extracts eligible links with Cheerio. Title batches are capped at 50. The scheduler still allows one active live run and one request at a time, spaces requests by at least 1,000 ms, and enforces 100 requests/run, 15 seconds/request, 180 seconds/run and 5 MB/response. This request cap is an application safeguard, not a Wikimedia allowance.

The current search profile reports title resolution, parsing, scheduler wait, network time and identity/link cache hits. Resolution includes request scheduling and network activity, so these timings overlap and must not be added. Identity entries are bounded to 1,024 items/2 MB, extracted observations to 32 items/8 MB, and the scheduler response cache to 32 entries/10 MB; all have a five-minute TTL. A repeated page retrieval in the sample below used two semantic cache hits and no Wikipedia requests.

A cold per-article lookup in this standalone comparison made two actual API requests: one identity/redirect query and one rendered-page parse. A complete DFS run can resolve source/target together and batch up to 50 pending titles, so the sample's two requests per page should not be extrapolated directly to every run. At the 1,000 ms scheduler spacing, network wait and remote response time dominate the first-read wall time. The three-page sample's live parse time averaged 209 ms; the local parse time averaged 194 ms, so local parsing was not the main source of the observed speed difference.

The strict iterative DFS remains O(V + E) in its observed graph and is unchanged. Earlier deterministic acceptance measured a 100,000-node deep fixture at 2.26 seconds with a 448.7 MiB RSS increase; this does not include Wikipedia traffic. The UI loads a bounded 100-node React Flow window; an earlier synthetic 100,000-node layout test took 37 ms. Run storage and page reads are bounded, and SSE publishes recorded progress without sending the full graph on every event. This Module 1 comparison did not load-test SSE or the browser event stream.

## Kiwix environment

The [official Kiwix catalog](https://download.kiwix.org/zim/wikipedia/) listed `wikipedia_en_computer_nopic_2026-12.zim` at 654 MiB. Its actual size was 686,145,859 bytes (686.15 MB / 0.639 GiB). The SHA-256 matched the official `.meta4` metalink. The data folders are outside the repository at `~/WikiPathData/{zim,database,metadata}`; the `database` folder was empty when Module 1 closed. The verified ZIM and extracted official macOS arm64 `kiwix-tools` 3.8.1 binary are not repository files. The official [`kiwix-serve` documentation](https://github.com/kiwix/kiwix-tools/blob/main/docs/kiwix-serve.rst) supports binding to the loopback address; no system-wide install or Docker daemon was used.

The native server ran with one worker on `127.0.0.1:8179`. The provider prototype only accepts loopback HTTP, follows bounded same-origin redirects, rejects missing/non-HTML/oversized results and distinguishes timeout/cancellation. It reuses the existing ordered link extractor. Kiwix's rewritten local link hrefs are retained as observed; the article URL is derived from the actual returned page heading, not presented as an original Wikipedia href. Local ZIM entry paths are not claimed to be MediaWiki page IDs. No per-article revision identifier was available from the ZIM prototype.

## Small live and local comparison

The final benchmark used `Computer`, `Computer science` and `Artificial intelligence`. Each first-read pass loaded an article once from each source; a second pass measured repeated reads. The first live pass was cold with respect to this process's provider caches, and the repeated pass used those caches. The Kiwix prototype has no application cache. macOS file caches were not cleared, so “first read” is not a guaranteed cold-disk measurement.

| Source and pass | Total ms avg / median | Network / retrieval ms avg / median | Parse ms avg / median | API requests per article avg / median | Cache hits per article avg / median |
|---|---:|---:|---:|---:|---:|
| Live Wikipedia, first read | 3,081 / 3,002 | 2,376 / 2,401 | 209 / 165 | 2 / 2 | 0 / 0 |
| Live Wikipedia, repeated | 0.72 / 0.78 | 0 / 0 | 0 / 0 | 0 / 0 | 2 / 2 |
| Kiwix, first read | 217 / 226 | 23 / 24 | 194 / 202 | 0 / 0 | 0 / 0 |
| Kiwix, repeated | 196 / 194 | 14 / 12 | 182 / 182 | 0 / 0 | 0 / 0 |

Each Kiwix read used one local HTTP article request/hop. It made zero Wikipedia requests. The live rows used the existing configured contact, serial scheduler, request cap and timeout settings. Six live API requests were made in this final benchmark: two per article on first read and none on repeated reads. A preliminary benchmark before a namespace-filter correction used another six requests; its measurements are excluded from the table.

For Live Wikipedia, the timing column is the scheduler's accumulated network time across the identity and parse requests. For Kiwix, it is wall time from the local request through the completed response body. The live resolution measure includes scheduler wait and remote work, so these timing values overlap and do not sum to total wall time.

The median first-read wall time was about **13.3× lower** for Kiwix (3,002 ms live, 226 ms local) in this small sample. It is a single observed sample and not a service-level promise. Live network response time and policy-safe pacing account for most of the gap; repeated live reads were faster because of the existing provider caches, while Kiwix still fetched and parsed each page.

| Article | Canonical titles match | Live eligible links | Kiwix eligible links | Matching ordered title/label prefix | Evidence only in live / only in Kiwix |
|---|---:|---:|---:|---:|---:|
| Computer | yes | 757 | 504 | 1 | 253 / 0 |
| Computer science | yes | 355 | 196 | 0 | 159 / 0 |
| Artificial intelligence | yes | 853 | 218 | 0 | 635 / 0 |

“Evidence only” compares normalized target title and observed label pairs; the ZIM rewrites hyperlink hrefs to local paths. All three article titles matched, but none had an identical full ordered title/label list. The first mismatch occurred after one matching pair for `Computer` and at the first pair for the other two articles. Live and ZIM revision IDs were unavailable in the returned observations, and the ZIM publication date does not identify the revision of each article. These results do not establish revision equivalence, full hyperlink coverage or strict-DFS equivalence. They are a concrete reason to keep this provider isolated from production DFS.

## Performance and scope conclusions

- Batching and bounded semantic caches reduce duplicate resolution work without changing DFS option order. A controlled 50-sibling fixture recorded 101 requests/100,000 ms pacing wait before batching and 52 requests/51,000 ms after batching, with the same 51-visit order.
- The benchmark's first-read live cost was dominated by remote work; local Cheerio parsing remained roughly 0.2 seconds per article. Larger pages may need memory observation because process RSS rose about 320 MB over this three-article benchmark (peak process RSS about 432 MB). This is the Node benchmark process and not the separate Kiwix daemon's RSS.
- Kiwix is much faster for these local reads, but observed link counts/order/labels differ substantially and article revisions could not be aligned. This dataset is therefore a research prototype only; it is not suitable as a drop-in source for the exact live DFS path under the current evidence requirements.
- At the end of Module 1, no SQLite or production provider wiring had been introduced. Module 2 was authorized separately afterward; it does not connect Kiwix or change DFS, Guided DFS, the frontend, request limits or pacing.

## Reproducing the local prototype

With the verified ZIM and native Kiwix tool in `~/WikiPathData`, start the server on loopback:

```sh
"$HOME/WikiPathData/metadata/kiwix-tools/kiwix-serve" \
  --address=127.0.0.1 --port=8179 --threads=1 \
  "$HOME/WikiPathData/zim/wikipedia_en_computer_nopic_2026-12.zim"
```

In another terminal, run the bounded benchmark:

```sh
npm --workspace backend run poc:kiwix:benchmark -- \
  "Computer" "Computer science" "Artificial intelligence"
```

The command loads the existing ignored root `.env` without printing it. It exits before live requests when live access is disabled, and accepts at most five article titles per invocation. Keep the native server loopback-only and keep downloaded data outside Git. The archive download used curl's continue-at mode; the final archive size and full SHA-256 were checked against Kiwix's metalink before use.

## Module 2 — persistent SQLite article cache

### Implementation and behavior

The Live Wikipedia provider now checks its existing scheduler-scoped in-memory identity and observation LRUs first, then a persistent SQLite cache, then the existing protected MediaWiki requests. SQLite hits count as cache hits and add zero API requests. A successful full rendered-page extraction is stored with its page identity in an atomic transaction. Failed and partial extraction results are not stored as complete observations. DFS still consumes the saved links in their original DOM order.

The implementation uses Node 24's built-in `node:sqlite` `DatabaseSync`, so no native npm dependency or package lock change was needed. The project engine is pinned to Node `>=24 <25`; the SQLite API is currently listed as **Stability 1.1 — Active Development**, which is a maintenance limitation. The database defaults to `~/WikiPathData/database/graph.sqlite`, outside the repository, with a 1 GiB maximum and 24-hour TTL. Override the location, byte budget and TTL with `WIKIPATH_ARTICLE_CACHE_DB_PATH`, `WIKIPATH_ARTICLE_CACHE_MAX_BYTES` and `WIKIPATH_ARTICLE_CACHE_TTL_MS` in the ignored root `.env`; the implementation never creates or replaces `.env`.

The schema contains:

- `articles`: source-scoped canonical page ID, title, canonical URL, namespace and identity timestamp.
- `article_observations`: source-scoped complete extraction state, nullable revision ID, original retrieval timestamp, cache timestamp and extraction schema version.
- `article_links`: exact order, original href, safe click URL, label, context, target reference, nullable resolved page ID, redirect evidence and traversal-neutral status evidence.
- `redirects`: source-scoped alternate title, canonical page ID, redirect chain and resolution time.
- `cache_metadata`: source, SQLite schema version, data-source version and extraction schema version.

Indexes cover source/article order, resolved link targets, redirect destination IDs and observation freshness. Every data key includes a source identifier; current runtime writes `live-wikipedia` only. The disconnected Kiwix prototype is not wired to this cache. Data-source/schema mismatch invalidates that source's rows; extraction-version changes remove observations and links but retain article identities. Expired records miss and are removed as encountered. Cached observations retain their actual historical `retrievedAt` and report provider kind `cached`.

The SQLite file uses `journal_mode=DELETE`. Writes stop when the cache budget would be exceeded, when the configured SQLite page cap is reached, or when a write would leave less than 25 GiB free. The backend does not compact or automatically evict data; it safely continues with the existing in-memory cache and live request path. To clear it, stop the backend and remove only `graph.sqlite` and its matching `-journal`, `-wal` or `-shm` sidecars. Never remove the separate Kiwix archive during cache cleanup. `.gitignore` excludes the SQLite database and sidecars.

### Deterministic verification

`backend/test/sqlite-article-cache.test.ts` covers canonical redirect mapping, exact labels/hrefs/order, revision preservation, close/reopen persistence, expiry, extraction/schema invalidation, source isolation, partial-observation rejection, free-space/database budget skips, initialization failure and live-provider fallback when cache operations fail. A provider integration test reopens a database through a fresh provider/scheduler and confirms that valid SQLite hits use zero network requests; repeated calls then hit the in-memory cache. Existing DFS/cancellation tests continue to cover traversal behavior without live Wikipedia calls.

### Bounded benchmark

Run the benchmark only after configuring an operator contact and enabling Live Wikipedia. Point it at a new external database path so it never reuses the app cache, for example:

```sh
WIKIPATH_ARTICLE_CACHE_DB_PATH=~/WikiPathData/database/module2-benchmark.sqlite \
  npm --workspace backend run cache:benchmark
```

The script refuses to use an existing SQLite file. It measures `Computer`, `Computer science` and `Artificial intelligence` in three stages: empty SQLite and direct Wikipedia retrieval; a fresh Node backend-provider worker reading the same database after the process boundary clears memory; and a repeated retrieval in that worker from memory. Each article stage includes identity resolution and a complete ordered-link observation. All live reads use the existing scheduler, pacing, retry, timeout, request and response limits. The script also replays the same deterministic backtracking fixture observations through cached and uncached providers and fails if the traversal signature differs.

#### Measured comparison (2026-12-21)

| Scenario | Retrieval average / median (ms per article) | Wikipedia API requests | Cache hits / misses | Cache hit rate | Average speedup vs. cold | API request reduction vs. cold |
|---|---:|---:|---:|---:|---:|---:|
| Cold SQLite and provider caches (direct Wikipedia) | 4,844.890 / 4,921.036 | 6 | 0 / 6 | 0% | 1.00× | 0% |
| Warm SQLite (fresh backend-provider process) | 5.625 / 4.329 | 0 | 6 / 0 | 100% | 861.36× | 100% |
| Warm memory (same process after SQLite stage) | 0.712 / 0.778 | 0 | 6 / 0 | 100% | 6,803.56× | 100% |

The successful run took **15,044 ms total**, including its two provider worker processes and offline DFS replay. It made **6 Wikipedia API requests total** in the cold stage (identity resolution and rendered-page retrieval for each article); both warm stages made zero, avoiding all six requests each would have required on a cold pass. The final fresh database was **630,784 bytes (616 KiB)** and held 3 article identities, 3 complete observations and 1,965 ordered links. In the warm worker, cache counters were 3 identity hits and 3 observation hits, with no misses, writes, expirations, invalidations, skips or failures.

The uncached and cached deterministic DFS replays were identical: visit sequence `[1, 2, 4, 3, 5]`, two normal backtracks, and the same ordered options and exact Source → Second branch → Destination evidence. A separate provider integration test also reopens saved live observations through a fresh provider/scheduler and verifies zero-request retrieval with unchanged traversal evidence. These checks show that persistence does not reorder links or change backtracking/path reconstruction for the same observations.

The live sample is deliberately small and is not a broad performance guarantee; Wikipedia content and response times can change. “Cold” means the fresh benchmark database and provider caches were empty, not that Wikimedia or macOS filesystem caches were cleared. The SQLite stage uses a fresh Node process running the same backend `MediaWikiProvider` and cache code, which clears process memory; it does not include an Express HTTP request or a full `server.ts` shutdown/start cycle. Retrieval numbers therefore measure the provider/cache path without HTTP overhead. A preliminary Module 2 attempt completed retrieval but its reporter failed while serializing DFS output; its request count was not captured and is excluded from the table. Its separate benchmark database was preserved. The reported values come only from the subsequent successful run on another fresh database. The application's default database was not opened or changed.

The live run used the existing serialized, paced request scheduler and its configured safeguards. Current [MediaWiki API etiquette](https://www.mediawiki.org/wiki/API%3AEtiquette) recommends descriptive contact-bearing User-Agent values, serial requests, caching and `maxlag` for noninteractive work; the [Wikimedia Foundation API Usage Guidelines](https://foundation.wikimedia.org/wiki/Policy%3AWikimedia_Foundation_API_Usage_Guidelines/en) prohibit harmful concurrency and excessive request rates. No request protections were bypassed. The contact is configured only in ignored local `.env`; it is not recorded here.

The SQLite file remains outside Git. The sample benchmark files were kept in `~/WikiPathData/database`; do not remove or overwrite the application's separate `graph.sqlite` database. Node 24's built-in `node:sqlite` remains a maintenance limitation because its documented status is **Stability 1.1 — Active Development**. No Kiwix integration or guided DFS work was started.
