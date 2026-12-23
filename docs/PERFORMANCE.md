# WikiPath performance analysis and source-aware retrieval

**Date:** 2026-12-22
**Scope:** Historical performance Modules 1–5 and current UI Modules 1–4. Guided DFS is now the only supported traversal algorithm. The Strict-versus-Guided measurements below are preserved as historical benchmark evidence from before Strict DFS was removed; they do not describe current selectable modes.

## Current performance profile

The current runtime checks bounded memory and source-scoped SQLite caches, then uses the local Kiwix dataset when explicitly enabled, followed by the existing protected Live Wikipedia provider. Kiwix identity checks use loopback HEAD requests; full HTML and ordered link extraction are fetched only for expanded articles. Live requests resolve identities through the fixed Action API endpoint and extract rendered article HTML with Cheerio. The scheduler still allows one active run and one request at a time, spaces requests by at least 1,000 ms, and enforces 100 requests/run, 15 seconds/request, 180 seconds/run and 5 MB/response. This request cap is an application safeguard, not a Wikimedia allowance.

The search profile reports title resolution, parsing, scheduler wait, network time and identity/link cache hits, plus Kiwix local requests, cache hits and retrieval time. Resolution includes request scheduling and network activity, so these timings overlap and must not be added. Each provider's identity cache is bounded to 1,024 items/2 MB and observations to 32 items/8 MB; the Live scheduler response cache is bounded to 32 entries/10 MB. The source-aware profile distinguishes Kiwix HTTP requests from actual Wikipedia API requests.

A cold per-article lookup in this standalone comparison made two actual API requests: one identity/redirect query and one rendered-page parse. A complete DFS run can resolve source/target together and batch up to 50 pending titles, so the sample's two requests per page should not be extrapolated directly to every run. At the 1,000 ms scheduler spacing, network wait and remote response time dominate the first-read wall time. The three-page sample's live parse time averaged 209 ms; the local parse time averaged 194 ms, so local parsing was not the main source of the observed speed difference.

At this Module 1 performance checkpoint, the iterative Strict DFS was O(V + E) in its observed graph and unchanged. UI Module 4 later made the relevance-ranked Guided DFS the sole algorithm. Earlier deterministic acceptance measured a 100,000-node deep fixture at 2.26 seconds with a 448.7 MiB RSS increase; this does not include Wikipedia traffic. The UI loads a bounded 100-node React Flow window; an earlier synthetic 100,000-node layout test took 37 ms. Run storage and page reads are bounded, and SSE publishes recorded progress without sending the full graph on every event. This Module 1 comparison did not load-test SSE or the browser event stream.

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

## Module 3 — production Kiwix integration

**Verified:** 2026-12-21 on `performance-optimization`. The existing ZIM was reused; no dataset was downloaded. The ignored `.env` was preserved. Kiwix was enabled only for the benchmark process and the existing `kiwix-serve` was bound to loopback on port 18179 for these checks.

The runtime pipeline checks source-aware memory and SQLite caches, then the configured local Kiwix archive, then the protected Live Wikipedia provider. Kiwix identities are resolved through bounded loopback HEAD requests and observed redirects. Full HTML extraction happens for DFS-expanded articles, using the existing Cheerio link extractor and preserving original local hrefs, labels, context and link order. Kiwix and Live rows use separate SQLite source namespaces; Kiwix rows are versioned by the configured ZIM SHA-256. The UI and exact path display article identity source, link-observation source and the Kiwix snapshot when applicable.

### Archive and source coverage

- Dataset: `wikipedia_en_computer_nopic_2026-12.zim`, **686,145,859 bytes** (about 654 MiB), SHA-256 `20e58fa8ffbcaaaa8f4eab0a987508a034a0565602f16f2aca348879533f3bd4`.
- The bounded five-article sample covered `Computer`, `Computer science`, `Internet` and `Ada Lovelace` locally (**4/5, 80%**). `Mount Everest` returned a Kiwix miss and used Live Wikipedia. This is sample coverage only; the computer-focused ZIM is not the entirety of Wikipedia.
- No per-article revision identifier is available from this ZIM. Module 1 already measured material differences in live vs. ZIM link counts and ordered labels. The production adapter preserves order within each chosen observation; it does not assert that a ZIM traversal matches a current Live Wikipedia traversal.

### Measured retrieval comparison

| Scenario | Sample | Average / median ms per article | Wikipedia API requests | Kiwix HTTP requests | Cache hits | Hit rate |
|---|---:|---:|---:|---:|---:|---:|
| Module 2 cold Live baseline | 3 | 4,844.890 / 4,921.036 | 6 | 0 | 0/6 | 0% |
| Module 3 direct cold Live baseline | 5 | 2,898.466 / 2,938.956 | 10 | 0 | 0/10 | 0% |
| Module 3 cold Kiwix, local hits | 4 | 157.067 / 158.717 | 0 | 8 | 0/8 | 0% |
| Module 3 warm SQLite, local hits | 4 | 2.519 / 2.064 | 0 | 0 | 8/8 | 100% |
| Module 3 warm memory, local hits | 4 | 0.320 / 0.289 | 0 | 0 | 8/8 | 100% |

The cold local retrieval average was **18.45× faster** than the matched Module 3 direct Live sample. Dividing the historical Module 2 cold average by the Module 3 Kiwix average gives **30.84×**, but those measurements used different articles and network conditions, so this is an indicative cross-module ratio rather than a controlled comparison. Warm SQLite and memory rows are provider-level lookups and become dominated by local cache/measurement overhead.

For the same five titles, direct Live retrieval made 10 API requests. The hybrid cold pass made 2 API requests for the single page missing from Kiwix and **avoided 8 requests (80%)** for the four locally covered titles. Cold Kiwix used 8 local HTTP requests (one HEAD identity lookup and one full article GET for each of the four locally retrieved articles). The Live fallback made one additional Kiwix HEAD miss plus two protected API requests. The complete benchmark, including all cold and warm stages, took **24,254 ms**.

The temporary benchmark database was created and removed under `~/WikiPathData/database`, without opening or modifying the application's `graph.sqlite`. Its measured size before cleanup was **749,568 bytes** and it held 4 Kiwix identities/observations plus 1 Live identity/observation. Cache records remained source-separated.

### Bounded traversal results

The Kiwix-only benchmark used source `Ada Lovelace`, target `Computer`, and budgets 100, 500 and 1,000. Live Wikipedia was explicitly disabled. Each run recorded `found` after 37 unique visits, with 35 exact path clicks, 3,407 extracted options, 48 options examined, one failed branch return, one retrieval failure, zero normal backtracks and zero Wikipedia API requests. Each run made 1,084 loopback Kiwix HTTP requests, mostly lightweight identity HEAD requests while pre-resolving links, and recorded 564 cache hits.

| Article budget | Terminal status | Visits | Kiwix requests | Wikipedia requests | Elapsed ms |
|---:|---|---:|---:|---:|---:|
| 100 | found | 37 | 1,084 | 0 | 6,979 |
| 500 | found | 37 | 1,084 | 0 | 6,187 |
| 1,000 | found | 37 | 1,084 | 0 | 6,158 |

The recorded first route was `Ada Lovelace → Ada Lovelace (microarchitecture) → Nvidia → Artificial intelligence → Artificial general intelligence → Superintelligence → Alan Turing → Turing test → General game playing → Knowledge representation and reasoning → Natural-language user interface → User interface → Interface (computing) → Software → JavaScript → Java (programming language) → Object-oriented programming → Method (computer programming) → Object (computer science) → Software development → Data modeling → Conceptual schema → Database → SQL → Declarative programming → Computer science → Computational science → Computing → ENIAC → Ballistic Research Laboratory → John von Neumann → Klára Dán von Neumann → MANIAC I → Von Neumann architecture → Stored-program computer → Computer`. This route is the recorded DFS result from this ZIM snapshot, not a claim about the current live graph. The single retrieval failure remained truthfully counted; it did not prevent the separately recorded `found` result.

### Verification and limitations

Deterministic tests verify Kiwix-only retrieval with no Wikipedia requests, Live fallback for an archive miss, separate Kiwix/Live SQLite namespaces, Kiwix redirect evidence, cancellation without late fallback, bounded cache hits after provider restart, and identical cached/uncached DFS visit order, backtracking and exact path. End-to-end checks verify source labels in the existing interface. All Live benchmark requests used the configured scheduler, User-Agent, serial pacing, timeout, retry, request cap and response-size limit.

Kiwix remains explicitly configured rather than enabled by default: the local server must be started against the configured ZIM, and the dataset covers only a subset of English Wikipedia. Local sources can produce different DFS routes because ZIM article observations can differ from current Live Wikipedia. The traversal sample also shows that Kiwix HTTP identity requests can substantially exceed unique article visits because DFS pre-resolves candidate links; HEAD requests avoid transferring full article bodies for those candidates. No route is shown as found unless the recorded traversal reaches it. At Module 3 closeout, Module 4 was not started; the later owner-approved Module 4 results are below.

## Module 3.1 — retrieval pipeline optimization

**Verified:** 2026-12-22 on `performance-optimization`. Module 3 was committed first as `14c6765`; Module 3.1 was later committed and pushed as `fb80b0c` after the owner's explicit request. No main-branch merge occurred. The existing 686,145,859-byte `wikipedia_en_computer_nopic_2026-12.zim` was reused; no additional dataset was downloaded. `.env` and the application's `graph.sqlite` were preserved. Temporary SQLite databases were created under `/private/tmp` and removed by the benchmark. Available disk space remained 50 GiB, above the 25 GiB requirement.

### Root cause findings

1. `runDepthFirstSearch.preResolveOptions` looked ahead by up to 50 unresolved options. Direct Live Wikipedia can batch this efficiently, but `KiwixGraphProvider.resolveArticles` performs a local HEAD lookup for every candidate before any Live fallback. The work included options that strict DFS never consumed. This happened on Kiwix-sourced frames and on Live-sourced frames handled by the hybrid provider.
2. Same normalized identity keys were not coalesced before local work, concurrent same-title calls did not share an in-flight request, and confirmed local 404s were not cached across provider restarts. Repeated misses therefore caused avoidable local HTTP requests.
3. Redirect hops were not redundant work: the Kiwix canonical title and redirect chain depend on following them. They remain bounded, observed and counted. No custom HTTP transport was justified. Kiwix-only failures for missing source/destination pairs still require two local identity requests.

### Kiwix-only end-to-end comparison

Cold runs used a fresh SQLite database for each pair/budget; SQLite-warm reopened that database with a new provider; memory-warm repeated in the same provider session. There were zero Wikipedia API requests in all Kiwix-only rows. Results below compare the previous Module 3 code with the optimized code on the same ZIM and settings.

| Source → destination | Budget | Status / visits before → after | Search duration before → after (ms) | Kiwix HTTP requests before → after | Reduction | Path clicks after |
|---|---:|---|---:|---:|---:|---:|
| Ada Lovelace → Computer | 100 | found / 37 → found / 37 | 6,473.6 → 2,876.2 | 1,084 → 75 | 93.1% | 35 |
| Ada Lovelace → Computer | 500 | found / 37 → found / 37 | 6,165.2 → 2,748.8 | 1,084 → 75 | 93.1% | 35 |
| Ada Lovelace → Computer | 1,000 | found / 37 → found / 37 | 6,178.9 → 2,718.8 | 1,084 → 75 | 93.1% | 35 |
| Computer → Artificial intelligence | 100 | limit reached / 100 → limit reached / 100 | 13,858.8 → 6,073.3 | 2,840 → 209 | 92.6% | — |
| Computer → Artificial intelligence | 500 | found / 191 → found / 191 | 23,703.2 → 12,256.4 | 4,215 → 399 | 90.5% | 186 |
| Computer → Artificial intelligence | 1,000 | found / 191 → found / 191 | 23,753.3 → 12,335.6 | 4,215 → 399 | 90.5% | 186 |
| Film → Marvel Comics | 100 | incomplete / 0 → incomplete / 0 | 2.1 → 7.1 | 2 → 2 | 0% | — |
| Film → Marvel Comics | 500 | incomplete / 0 → incomplete / 0 | 1.3 → 2.3 | 2 → 2 | 0% | — |
| Film → Marvel Comics | 1,000 | incomplete / 0 → incomplete / 0 | 1.2 → 2.1 | 2 → 2 | 0% | — |
| Mathematics → Algorithm | 100 | incomplete / 0 → incomplete / 0 | 6.2 → 7.2 | 2 → 2 | 0% | — |
| Mathematics → Algorithm | 500 | incomplete / 0 → incomplete / 0 | 4.9 → 6.0 | 2 → 2 | 0% | — |
| Mathematics → Algorithm | 1,000 | incomplete / 0 → incomplete / 0 | 4.9 → 5.7 | 2 → 2 | 0% | — |

Across the 12 cold searches, Kiwix HTTP requests fell **14,534 → 1,244 (91.4% fewer)** and summed search duration fell **80.15 s → 39.04 s (2.05× faster)**. The 36-search benchmark suite (all three cache stages) took **82.15 s → 40.18 s (51.1% less total execution time)**. The Ada and Computer → Artificial intelligence cold paths, visit sequences, normal backtracks, failed branch returns and outcomes were identical before and after. Found routes stayed at 35 and 186 clicks respectively. The two pairs outside this ZIM's coverage still stop before traversal; there is no claimed route.

| Cache condition (12 searches each) | Mean search time before → after | Summed time before → after | Kiwix requests before → after | Memory hit rate before → after | SQLite hit rate before → after |
|---|---:|---:|---:|---:|---:|
| Cold cache | 6,679.5 → 3,253.3 ms | 80.15 → 39.04 s | 14,534 → 1,244 | 28.6% → 12.4% | 6.2% → 0% |
| Warm SQLite (provider restarted) | 70.1 → 31.5 ms | 841.3 → 378.1 ms | 19 → 0 | 43.2% → 25.8% | 99.7% → 96.9% |
| Warm memory (same provider) | 61.6 → 28.8 ms | 738.7 → 345.5 ms | 19 → 0 | 56.1% → 63.0% | 99.6% → 93.8% |

Cache rate is hits divided by hits plus misses for identity, observation and negative-identity lookups. A memory miss is a first-tier lookup that continues to SQLite; SQLite hit rate is conditional on a lookup reaching SQLite. Lower cold hit rates reflect eliminating many speculative/repeated checks, not a performance regression. The optimized disposable SQLite files ranged from **65,536 bytes to 11,341,824 bytes**; all remained well under the configured cache budget.

### Bounded hybrid comparison

Each pair used budget 100 and a benchmark API cap of 20 requests. The cap is lower than the configured validated maximum; scheduler pacing, serialization, timeout, retries, cancellation and all other API safeguards remained active. Every run reached its 20-request cap and ended `incomplete`, so none of these searches claims a destination path.

| Pair | Visits before → after | Cold duration before → after (ms) | First traversal event before → after (ms) | Kiwix requests before → after | Wikipedia API requests before → after | Optimized visited source mix | Failures / outcome |
|---|---:|---:|---:|---:|---:|---|---|
| Ada Lovelace → Computer | 18 → 18 | 27,906.7 → 27,590.5 | 38.0 → 38.6 | 690 → 30 (95.7% fewer) | 20 → 20 | Kiwix 9, Live 9 | 1 / incomplete |
| Computer → Artificial intelligence | 97 → 97 | 35,646.1 → 27,186.5 | 42.7 → 45.1 | 2,772 → 196 (92.9% fewer) | 20 → 20 | Kiwix 89, Live 8 | 1 / incomplete |
| Film → Marvel Comics | 10 → 10 | 22,923.7 → 22,944.8 | 420.6 → 359.9 | 376 → 12 (96.8% fewer) | 20 → 20 | Live 10 | 1 / incomplete |
| Mathematics → Algorithm | 10 → 10 | 25,876.5 → 23,856.3 | 340.7 → 361.2 | 393 → 12 (96.9% fewer) | 20 → 20 | Live 9 | 1 / incomplete |

Across these four cold hybrid runs, local HTTP requests fell **4,231 → 250 (94.1% fewer)**; Wikipedia API requests remained **80 → 80**, with every run at the same 20-request cap. Summed per-search duration fell **112.35 s → 101.58 s (1.11× speedup; 9.6% less elapsed time)**. The hybrid sample reached its external request cap, so the unchanged API count is expected and is not presented as an API reduction. The one-visit Mathematics difference is an external Live Wikipedia observation difference across benchmark dates; Live HTML is mutable. The fixed ZIM path comparisons are deterministic and matched exactly.

### Memory and remaining limits

The optimized benchmark recorded peak RSS from **701.1 to 729.6 MiB** across its 36 Kiwix-only scenarios, versus **584.2 to 679.3 MiB** in the earlier baseline process. Each benchmark ran all 36 cases inside one Node process, so later rows inherit retained V8 heap from earlier runs; the recorded peak is whole-process RSS, not per-search heap. The 2 MiB identity/8 MiB observation in-memory bounds are unchanged, the added negative map is capped at 2,048 entries, and SQLite retains its existing size/free-space rules. The higher observed process RSS is not hidden; isolated heap profiling is still needed before claiming memory reduction or equivalence.

Dataset coverage is partial: the Kiwix-only pair runs found Ada Lovelace → Computer and Computer → Artificial intelligence in the snapshot; Film/Marvel Comics and Mathematics/Algorithm did not resolve both inputs locally. Hybrid runs used Live observations where Kiwix was missing. The ZIM has no per-article revision IDs and its link graph may differ from current Wikipedia, so the recorded local route is snapshot-specific. The full DFS result remains in memory during each run and the per-search durations are provider/DFS measurements, not browser-rendering latency.

Module 3.1 closeout (historical status, before Module 4 authorization): the lazy hybrid, duplicate normalized-key, in-flight request, negative TTL/source and snapshot invalidation, accurate HTTP error accounting, and exact DFS replay tests passed. At that earlier point Module 4 had not started.

## Performance Module 4 — Strict DFS versus Guided DFS (2026-12-22; historical comparison)

### Method and limits

The benchmark reused the existing `wikipedia_en_computer_nopic_2026-12` ZIM, snapshot `sha256:20e58fa8ffbcaaaa8f4eab0a987508a034a0565602f16f2aca348879533f3bd4`, and fresh temporary SQLite files outside the repository. Every search ran in an isolated Node process. Each cache condition and mode used the same seven pairs and budgets 100, 500 and 1,000. Both Kiwix-only and hybrid had 21 runs per mode per cache condition. Hybrid's per-scenario Wikipedia API cap was four. Existing serial scheduling, request spacing, timeouts, cancellation and global limits remained active; no limit was raised or bypassed. The `.env`, existing application database and ZIM were not modified, and no dataset was downloaded.

Pairs: Ada Lovelace → Computer; Computer → Artificial intelligence; Film → Marvel Comics; Mathematics → Algorithm; Python (programming language) → Machine learning; Apollo 11 → Moon; World War II → United Nations. The first four include the required examples; the last three extend the sample. “Cold” means fresh application caches and a new benchmark SQLite file; OS disk caches were not cleared. Warm SQLite reuses observations after process restart. Warm memory repeats retrieval in the same backend process. Hybrid was measured cold only because live article observations are mutable and live searches are intentionally bounded.

The first full harness pass's hybrid request display subtracted local Kiwix requests from a Wikipedia-only counter, so that hybrid display was discarded. A later unprivileged hybrid attempt could not reach the loopback Kiwix service and was stopped at 40 scenarios; its partial results were also discarded. The completed hybrid rerun used local-network access, actual Wikipedia request counts and explicit inter-scenario scheduler spacing. The cold Kiwix-only rows came from the full pass; all hybrid rows below came from the completed 126-scenario rerun. Search times are summed and summarized per 21-scenario group; the hybrid matrix harness itself took **593.9 seconds** end to end.

### Kiwix-only results

| Cache condition | Mode | Found | Sum / mean / median search time (ms) | Visits | Backtracks | Mean found path clicks | Kiwix HTTP requests | Wikipedia API requests | Mean scoring time (ms/run) | Max isolated RSS |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Cold | Strict | 7/21 | 82,893 / 3,947 / 24.1 | 1,253 | 6 | 145.9 | 2,709 | 0 | 0 | 702.7 MiB |
| Cold | Guided | 9/21 | 2,702 / 128.7 / 24.1 | 24 | 0 | 1.7 | 63 | 0 | 2.96 | 320.4 MiB |
| SQLite warm | Strict | 7/21 | 1,306 / 62.2 / 5.8 | 1,253 | 6 | 145.9 | 20 | 0 | 0 | 244.0 MiB |
| SQLite warm | Guided | 9/21 | 256 / 12.2 / 5.3 | 24 | 0 | 1.7 | 0 | 0 | 3.10 | 134.8 MiB |
| Memory warm | Strict | 7/21 | 800 / 38.1 / 0.7 | 1,253 | 6 | 145.9 | 20 | 0 | 0 | 317.4 MiB |
| Memory warm | Guided | 9/21 | 63 / 3.0 / 0.6 | 24 | 0 | 1.7 | 0 | 0 | 2.14 | 135.8 MiB |

Cold local requests fell **97.7%** (2,709 → 63), visits fell **98.1%** (1,253 → 24), and summed search duration fell **96.7%** (82.89 → 2.70 seconds, 30.7×). The warm SQLite comparison was 5.1× lower summed search time and 20 → 0 Kiwix requests. The warm-memory comparison was 12.7× lower and also 20 → 0 requests. Guided scoring averaged 2–3 ms per Kiwix-only search. The requests and visits are totals across the 21 budget/pair scenarios, not per single search.

Kiwix-only Strict returned 7 Found, 2 Limit reached and 12 Incomplete outcomes. Guided returned 9 Found and 12 Incomplete outcomes. The incomplete cases could not resolve both requested inputs from this ZIM; they are not evidence that no route exists. The local coverage found both input pages for Ada → Computer, Computer → Artificial intelligence and Python → Machine learning. Strict needed budgets 500/1,000 for Computer → AI and Python → ML; Guided found these covered pairs at all three tested budgets. For the required examples, Ada → Computer used 37 Strict visits/35 clicks versus 2 Guided visits/1 click; Computer → AI used 191/186 versus 2/1 at budgets where Strict reached it.

For Kiwix warm SQLite, the weighted SQLite lookup hit rate was 96.9% Strict and 60.0% Guided. The per-scenario mean memory-cache hit rate was 9.2% Strict and 8.9% Guided. For memory-warm runs, the weighted SQLite hit rate was 93.7% Strict and 0% Guided (Guided had no SQLite hits and 42 lower-tier lookups); the per-scenario mean memory hit rate was 47.7% Strict and 64.3% Guided. Lower Guided SQLite hit share reflects its smaller, differently composed retrieval set, not a cache correctness change. SQLite files ranged from 64 KiB to 15.6 MiB across Kiwix-only scenarios.

### Hybrid cold results

| Cache condition | Mode | Found | Sum / mean / median search time (ms) | Visits | Backtracks | Mean found path clicks | Kiwix HTTP requests | Wikipedia API requests | Mean scoring time (ms/run) | Max isolated RSS |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Cold | Strict | 0/21 | 151,591 / 7,219 / 5,890 | 789 | 2 | — | 1,682 | 80 | 0 | 566.6 MiB |
| Cold | Guided | 21/21 | 47,969 / 2,284 / 2,958 | 51 | 0 | 1.4 | 66 | 30 | 10.98 | 323.7 MiB |
| SQLite warm | Strict | 0/21 | 102,679 / 4,889 / 4,746 | 829 | 2 | — | 40 | 80 | 0 | 322.1 MiB |
| SQLite warm | Guided | 21/21 | 564 / 26.9 / 24.7 | 51 | 0 | 1.4 | 0 | 0 | 11.57 | 145.6 MiB |
| Memory warm | Strict | 0/21 | 541 / 25.8 / 4.4 | 869 | 2 | — | 0 | 0 | 0 | 315.0 MiB |
| Memory warm | Guided | 21/21 | 204 / 9.7 / 8.5 | 51 | 0 | 1.4 | 0 | 0 | 8.28 | 145.6 MiB |

Cold Guided reduced local requests **96.1%** (1,682 → 66), Wikipedia API requests **62.5%** (80 → 30), and visits **93.5%** (789 → 51). Summed search time fell **68.4%** (151.59 → 47.97 seconds, 3.16×). Guided completed all 21 cold hybrid scenarios, each within the four-request cap. Strict completed none: 20 ended incomplete at the request cap and one hit the 100-article limit.

For SQLite-warm runs, Guided needed 0 local/API requests versus Strict's 40 local and 80 API requests. The Strict SQLite cache was only partly warm because its cold runs had stopped at the API cap; its later traversal continued using protected Live requests and still ended incomplete. Guided found all 21 targets from cached observations. Summed SQLite-warm time was 102.68 seconds Strict versus 0.56 seconds Guided. For memory-warm runs both modes needed zero external requests; Guided still found all 21 while Strict remained incomplete, with summed times 0.54 versus 0.20 seconds.

The warm cache rates are conditional on the observations each mode accumulated: weighted SQLite lookup hit rates were 84.2% Strict and 77.1% Guided after the cold seed; per-run mean memory hit rates were 8.2% and 18.1%. In memory-warm runs, per-run mean memory hit rates were 78.3% Strict and 100% Guided. The warm-stage outcomes are not independent live trials: they replay each mode's previously stored observations, so they isolate cache reuse and traversal behavior rather than representing a new Wikipedia sample. This is a bounded result for the current dataset and date, not a general claim about routes or completion rates.

### Interpretation and remaining limits

Exact canonical identity and title/label evidence were useful for these sampled destinations, but token overlap and bigram similarity can be misleading. Guided remains DFS and can descend into a highly scored dead end before considering other links; it does not guarantee a shorter path. The local ranking uses no external model and adds little measured CPU time, but its heuristic is language-specific and not a calibrated probability. All unvisited candidates remain in original link order with separate guided ranks; path evidence still comes only from canonicalized observed edges.

The tested ZIM is computer-focused and does not include all Wikipedia. Four of seven pairs had unavailable local input coverage. Hybrid searches combine source-aware observations only through the existing isolated source/snapshot pipeline; measured runs used the protected Live fallback where needed. Live article identity or links can change between runs. Peak RSS was measured per isolated search process: maxima were lower for Guided in this sample, but these values are not a long-duration production memory guarantee. Existing bounded cache, run-store and SQLite limits remain unchanged. Browser rendering latency was not included in search duration.

Module 4 adds tests while retaining the preexisting deterministic fixture suite. Its test counts and branch state are historical; final Module 5 verification is below.

## Module 5 — final integration and real-world validation (2026-12-22)

### Method

Canonical Live Wikipedia IDs were resolved before traversal for eight source/destination pairs. Each comparison used identical source mode, a fresh temporary SQLite file and fresh provider process (cold application cache), a 100-article budget, and the same **8 Wikipedia API requests per run** cap. The existing global serial scheduler remained active at 1,000 ms minimum spacing, with the normal 15 s request timeout, 180 s run cap, bounded response size, retry policy and cancellation. The 32 matrix scenarios ran sequentially against the same existing computer-focused ZIM snapshot. No warm-cache scenario was added to this final matrix; Module 4 contains the separate cold, SQLite-warm and memory-warm comparisons.

The main matrix took **173.315 seconds**. The five Guided-found hybrid routes were re-run separately in **31.908 seconds** and checked against each stored option ID, canonical target page ID, exact observed label and href, plus the source article's source/snapshot fields. All five checks passed. OS disk caches were not cleared; “cold” here refers to fresh process, provider caches and benchmark SQLite files.

Canonical identities used in the checks:

| Source | Canonical ID | Destination | Canonical ID |
|---|---:|---|---:|
| Film | 21555729 | Marvel Comics | 20966 |
| India | 14533 | Artificial intelligence | 1164 |
| Albert Einstein | 736 | Computer science | 5323 |
| Mathematics | 18831 | Algorithm | 775 |
| Python (programming language) | 23862 | Machine learning | 233488 |
| Cricket | 25675557 | Physics | 22939 |
| Sahara | 325363 | Cryptography | 18934432 |
| Mona Lisa | 70889 | Graph theory | 12401 |

Sahara → Cryptography and Mona Lisa → Graph theory were additional pairs not used in scoring development. The observed source pages had 505 and 247 eligible options respectively, with no direct hyperlink to the canonical destination. Absence of a direct edge does not show whether an indirect route exists.

### Hybrid results by pair

Each request entry below is **Wikipedia API / Kiwix HTTP**. `Incomplete` means the run stopped at the per-run API cap after one retrieval failure; it does not mean the graph is exhausted or no route exists. Python Strict visited 100 pages and hit the article budget without finding the target.

| Pair | Strict: outcome, time, visits, clicks, API/Kiwix | Guided: outcome, time, visits, clicks, API/Kiwix |
|---|---|---|---|
| Film → Marvel Comics | Incomplete, 9.96 s, 4, —, 8/6 | Found, 5.45 s, 3, 2, 4/3 |
| India → Artificial intelligence | Incomplete, 9.98 s, 4, —, 8/6 | Found, 3.64 s, 2, 1, 2/2 |
| Albert Einstein → Computer science | Incomplete, 9.26 s, 4, —, 8/6 | Found, 10.98 s, 5, 4, 8/5 |
| Mathematics → Algorithm | Incomplete, 10.44 s, 4, —, 8/6 | Found, 3.13 s, 2, 1, 2/2 |
| Python → Machine learning | Limit reached, 6.87 s, 100, —, 0/215 | Found, 0.37 s, 4, 3, 0/7 |
| Cricket → Physics | Incomplete, 8.95 s, 4, —, 8/6 | Incomplete, 10.41 s, 4, —, 8/6 |
| Sahara → Cryptography | Incomplete, 11.34 s, 4, —, 8/6 | Incomplete, 9.25 s, 4, —, 8/6 |
| Mona Lisa → Graph theory | Incomplete, 9.19 s, 4, —, 8/6 | Incomplete, 10.57 s, 4, —, 8/6 |

### Aggregate comparison

| Source | Mode | Found | Mean / median duration | Visited articles | Backtracks | Kiwix requests | Wikipedia API requests | Cache hit rate | Mean score time | Max isolated RSS |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Hybrid | Strict | 0/8 | 9.50 / 9.61 s | 128 | 0 | 257 | 56 | 2.9% | 0 ms | 566.1 MiB |
| Hybrid | Guided | 5/8 | 6.72 / 7.35 s | 28 | 0 | 37 | 40 | 1.9% | 16.3 ms | 340.4 MiB |
| Kiwix-only | Strict | 0/8 | 0.95 / 0.03 s | 100 | 0 | 229 | 0 | 2.9% | 0 ms | 566.6 MiB |
| Kiwix-only | Guided | 1/8 | 0.07 / 0.02 s | 4 | 0 | 21 | 0 | 0.8% | 1.1 ms | 300.5 MiB |

In this bounded hybrid cold sample, Guided's mean search time was **29.2% lower** (about **1.41× faster**) and median was **23.5% lower**. It used **85.6% fewer Kiwix requests** (257 → 37) and **28.6% fewer Wikipedia API requests** (56 → 40), and found five sampled routes where Strict found none. The average Guided scoring time (16.3 ms) was small beside its 6.72 s mean wall time. Search completion and request count are coupled: a run that finds a destination earlier can stop before spending its full API allowance. These results do not establish that Guided will improve arbitrary searches.

For Kiwix-only, both inputs were locally resolvable for **1/8 pairs**. Guided found Python → Machine learning after four visits with three clicks; Strict reached the 100-article limit after 100 visits. The other seven pairs were incomplete before DFS entered a page because one or both requested input identities were unavailable locally. Kiwix-only's 0.95 s Strict mean is dominated by the one 100-page run; the 0.03 s median reflects the seven fast input-resolution failures.

### Verified path evidence

| Guided-found pair | Recorded route and actual observed link labels |
|---|---|
| Film → Marvel Comics | Film —“comic book”→ Comic book —“Marvel Comics”→ Marvel Comics |
| India → Artificial intelligence | India —“artificial intelligence”→ Artificial intelligence |
| Albert Einstein → Computer science | Albert Einstein —“philosophy of science”→ Philosophy of science —“non-science”→ Non-science —“history of science”→ History of science —“computer science”→ Computer science |
| Mathematics → Algorithm | Mathematics —“Algorithms”→ Algorithm |
| Python → Machine learning | Python (programming language) —“Horovod”→ Horovod (machine learning) —“Comparison of deep learning software”→ Comparison of deep learning software —“machine learning”→ Machine learning |

Each route edge was independently matched to its stored option ID, target page identity, exact original href and label. The Film, India, Einstein and Mathematics observations were Live Wikipedia. All three Python route edges came from the Kiwix snapshot `sha256:20e58fa8ffbcaaaa8f4eab0a987508a034a0565602f16f2aca348879533f3bd4`. The local computer-focused archive is not full Wikipedia; source and destination identities can be available even when some intermediate branches are not.

### Reliability and readiness

The existing deterministic tests cover Kiwix service failure and local misses, malformed/extraction failures, Live request failures and retry/cap behavior, SQLite read/write/initialization failure, invalid URLs, one active run, cancellation, identical source/destination and source/snapshot reporting. A new test starts SearchManager with a corrupt SQLite file and confirms bounded in-memory operation remains available. The E2E suite now also cancels a run, returns to the form, starts a new run and finds a path. A built local app was started with `npm start` on loopback with both providers disabled; `/api/health` returned `ok` and `/` returned HTTP 200. The production smoke did not call Wikipedia.

Final checks passed: `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test` (**20 files / 151 tests**), `npm run test:e2e` (**7 tests**), `npm run build`, and `git diff --check`. The production bundle remains **536.49 kB minified / 167.37 kB gzip**, above Vite's 500 kB warning threshold. No chunking change was made: a manual split would not reduce total JavaScript transferred and no measured benefit was available. Two upstream Zod comment-annotation notices remain. Cache default/maximum, 24-hour TTL, external DB location and 25 GiB free-space guard remain unchanged; no automated cache cleanup was added.

This is the final Module 5 result, not deployment approval. The verified production shape is local loopback only. Module 4 is `2d9cbef`; Module 5 was committed and pushed as `fa944c3` on `performance-optimization`, then that branch was fast-forwarded into `main` after explicit owner authorization. The feature branch remains preserved on origin, and no new dataset was downloaded.

## Post-release UI Module 2 — bounded tree rendering

The existing iterative `layoutTree` still slices the recorded article input to the fixed 100-node canvas window before building its child index and assigning positions. It retains parent-depth placement and first-visit sibling order. A local synthetic 100,000-node deep-chain test produced exactly 100 rendered nodes and 100 positions, ending at `p99`; it took **26 ms** in the isolated Vitest case (27 ms total test-file time). This is a single local observation, not a repeated benchmark or a performance guarantee. The prior Module 5 run recorded 37 ms for the same test, so the observed difference is within expected run-to-run variation and is not claimed as an optimization.

The oval node, dashed Bézier stroke, semantic theme tokens and palette changes do not add graph records or change the window. Playwright verified canvas, minimap, edge and control colors in both explicit themes while retaining path, selected node and statistics. The 100-node limit remains unchanged. A run deeper than the window still has no visible tree paging after Module 1 removed the list; the rest of the tree and event history remain available through the existing paged APIs.

## Post-release UI Module 3 — full-screen article inspector

The inspector preserves the same 100-node React Flow window and reads only the stored tree and option records. Its five-item display pagination is client-side over the existing 50-item API pages; a search or status filter reads remaining stored pages for the selected article. The deterministic 60-option Playwright fixture crossed the API cursor boundary, confirmed default extraction order, and found its final-page search match. This validates behavior, not production-scale rendering speed. No dedicated large-option performance benchmark was run. Searching/filtering a high-degree stored article can temporarily retain all of that article's recorded options in the frontend, within existing backend run-record limits. The tree cap and any backend page or record limits remain unchanged.

The UI Module 2 fixture-backed browser suite passed **8/8** on isolated local ports 3003 (API) and 5175 (Vite), including explicit theme default, toggle, persistence after reload, contrast, reduced motion, responsive layout, selection, path and statistics. A first attempt used the prior 5174 port, which was already occupied by a local app configured for Live Wikipedia; one search was submitted to that app and its exact external request count could not be recovered from the failed test. The dedicated fixture ports were set before subsequent runs; all passing browser results above are from the isolated fixture server.

The final Module 2 production build emitted a **536.12 kB minified / 167.42 kB gzip** JavaScript bundle, above Vite's 500 kB warning threshold and 1.89 kB minified above the previous 534.23 kB build. Two upstream Zod annotation notices remain. No chunk split was introduced because no measured reduction in shipped JavaScript or safe benefit was established.

The Module 3 production build emitted a **545.41 kB minified / 169.60 kB gzip** JavaScript bundle, above Vite's 500 kB warning threshold. Two upstream Zod annotation notices also remain. No chunk-splitting change was made as part of the inspector work.

Module 3's final fixture-backed Playwright suite passed **11/11** on API port 3103 and web port 5179. The E2E configuration disallows reuse of pre-existing servers; the build and tests made no Wikipedia requests.

## Post-release UI Module 4 — Guided-only traversal and path visualization

This UI milestone did not run another live performance matrix or change the relevance-scoring formula. It removes the obsolete mode field/selector and keeps the existing Guided DFS scorer and stack-based traversal. Regression evidence is deterministic fixture coverage; historical two-mode measurements above remain explicitly historical.

The React Flow canvas remains capped at 100 nodes. Exact path emphasis now comes only from the recorded reconstructed path steps (source, actual option ID, and next article), rather than an inferred parent chain. When a path is longer than the visible tree window, the UI reports the hidden route-article count and does not draw or imply those hidden nodes/edges are visible. The application loads only the bounded path page needed to compare the visible window. The unsuccessful explored branches stay in the tree with their existing state styling. Existing dark/light themes, reduced-motion behavior and live event-driven active/backtracking cues remain in force.

No dedicated large-tree rendering benchmark was run for this milestone. The prior 100,000-record fixture confirmed that tree layout itself takes only the first 100 records; UI Module 5 remains the planned point for large-scale rendering optimization. UI Module 4's local fixture checks passed: 21 unit/integration test files (153 tests) and 12 Playwright tests. The production build completed at **545.43 kB minified / 169.71 kB gzip**; the existing Vite 500 kB warning and two upstream Zod annotation notices remain. The tests used isolated local fixtures and no live Wikipedia search.

## Post-release UI Module 5 — tree, inspector and frontend performance

### Environment and method

Measurements were taken on macOS arm64 with Node.js 24.14 and headless Playwright Chromium. The dedicated fixture API and Vite UI used loopback ports 3104 and 5181, server reuse disabled. The tests intercepted and aborted `https://en.wikipedia.org/**`; the fixture API injected `FixtureProvider`, so these measurements made no external Wikipedia requests and did not use Kiwix or SQLite. Each 100, 500, 1,000 and 5,000 article deep-chain search was repeated three times in one browser process. Results below are medians of those three runs. The optional 10,000 browser stress run was not run. Separate pure layout timings are medians of seven calls per case.

The previous implementation's recorded one-run 5,000-article baseline took **108,391 ms** to finish the fixture search and show the initial tree view, then **12,788 ms** to load the remaining recorded pages in the benchmark harness. Total measured duration was **121,179 ms**. The previous UI only laid out the first 100 records: its layout timings were 0.085 ms for 100 input records, 0.074 ms for 500, 0.036 ms for 1,000 and 0.036 ms for 5,000. That was a capped workload, so those layout numbers are not an equivalent all-node comparison.

The 108-second search bottleneck was traced to `InMemoryRunStore.appendEvent`: on every event it copied and serialized the full growing event history and partial node set to recompute its byte count. Incremental exact byte deltas replaced that repeated full-history scan; configured record and aggregate storage caps and the finalization reserve remain unchanged. The current comparison below includes that store fix as well as progressive tree loading and viewport-aware React Flow rendering. No DFS traversal code changed.

### Deep-chain fixture results

`First tree article` is time from Start click to the first rendered article button. `Search complete` is time from Start click through the budget-reached terminal result. `Load remaining pages` measures the subsequent explicit loading of all other stored tree pages and their UI updates. Zoom response is the measured click-to-viewport-change time after loading all pages.

| Recorded articles | First tree article, median | Search complete, median | Load remaining pages, median | React Flow article nodes mounted at sample | Browser heap sample | Zoom response, median |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 385 ms | 393 ms | 27 ms | 100 | 27.6 MB | 38 ms |
| 500 | 316 ms | 492 ms | 430 ms | 8 | 27.6 MB | 39 ms |
| 1,000 | 324 ms | 537 ms | 623 ms | 8 | 27.6 MB | 24 ms |
| 5,000 | 385 ms | 1,182 ms | 11,799 ms | 8 | 27.6 MB | 20 ms |

The 5,000 case's median total for search plus loading the remaining pages was **12,988 ms**, compared with the prior **121,179 ms**: about **9.33× faster**, or **89.3% less elapsed time** in this fixture. Search completion alone fell from 108,391 ms to a 1,182 ms median (about **91.7× faster**). The store's previous whole-history serialization was the main source of this end-to-end improvement; the 11.8-second remaining-page load shows that transferring, parsing and incrementally updating 5,000 tree records is still a material cost. These are synthetic local fixtures, not expected live Wikipedia timings.

The 5,000 run loaded all 5,000 recorded articles but had eight `.react-flow__node` article components mounted at the measurement point (0.16% of the loaded records). React Flow may mount more nodes when a larger region is visible; the 100-article runs mounted all 100 in two of three repetitions. This is viewport-aware mounting, not a hard component-count guarantee. Progressive tree API page size is 200; no tree records are silently omitted from the navigation controls. Article title search reports that it covers loaded records, and the destination action loads saved pages until the canonical target is present.

### Layout and wide-tree measurements

| Articles supplied to layout | Previous layout output | Previous median | Current deep-chain output | Current deep-chain median | Current wide-tree output | Current wide-tree median |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 100 | 0.085 ms | 100 | 0.022 ms | 100 | 0.006 ms |
| 500 | 100 | 0.074 ms | 500 | 0.072 ms | 500 | 0.030 ms |
| 1,000 | 100 | 0.036 ms | 1,000 | 0.103 ms | 1,000 | 0.071 ms |
| 5,000 | 100 | 0.036 ms | 5,000 | 0.689 ms | 5,000 | 0.407 ms |

The current wide fixture has one root and all other articles at depth one. It verifies that lane assignment remains linear and non-overlapping at these sizes; it is a layout-only benchmark, not a browser render benchmark. A 100,000-node deterministic layout test also verifies all positions are assigned. Deep and wide layouts use the same stable depth/lane coordinates. Very wide trees can require substantial horizontal panning, and same-depth nodes are not centered beneath their parent; no alternative layout design was introduced.

### Inspector and memory observations

A high-degree fixture with 2,000 saved hyperlinks was searched five times across the repeated benchmark runs. The median observed-link search took **311 ms**; one matching result was displayed, and the current search/manual-browsing batch is capped at 50 options. The browser-reported heap sample was 18.2 MB before and after the measured query. Scans use existing stored run-option pages, preserve original order and recorded score data, and abort old query requests. No Wikipedia request was observed.

`performance.memory.usedJSHeapSize` reported 27.6 MB at the end of each current tree sample, including 5,000 loaded records. An earlier single baseline sample reported 304 MB, but neither run collected a controlled peak or forced comparable garbage collection. Because these are one-point browser heap snapshots and not process peak RSS, they do **not** support a quantified memory reduction claim. The browser still retains loaded article records to support navigation; only visible React Flow node elements are bounded by the current viewport.

### Bundle composition

The previous frontend emitted one 545.43 kB minified JS chunk (169.71 kB gzip), triggering Vite's 500 kB warning. With dependency manual chunks, the current build emits:

| Chunk | Minified | Gzip |
|---|---:|---:|
| App and shared runtime | 353.14 kB | 106.17 kB |
| React Flow | 193.26 kB | 63.68 kB |
| Scheduler | 3.61 kB | 1.58 kB |
| **Total JavaScript** | **550.01 kB** | **171.43 kB** |

The largest chunk is 35.2% smaller and each JavaScript chunk is under 500 kB; the Vite size warning no longer appears because chunking is real, not because its threshold was raised. Total JavaScript grew by 4.58 kB minified (1.72 kB gzip), and the chunks are still all required for initial page use. This improves chunk composition and caching boundaries, not total transfer size. The build still emits two upstream Zod annotation notices.

### Coverage and limits

The fixture E2E suite verifies a successful 102-article path, exact path paging/highlighting, destination loading/focus, progressive loading and loaded/unloaded notices, both themes, reduced motion, inspector operation during traversal, keyboard activation, cancellation and restart. All performance suites block external Wikipedia requests. A separate tree layout test covers a wide branch; the 5,000 browser benchmark is a deep chain. The current browser benchmark does not measure a 5,000-node wide canvas, peak browser process memory, or long-duration cache growth. Large non-fixture live searches remain bounded by existing request and storage limits and were not run here.

The supported result is a local UI-performance milestone, not a claim of universal search speed. Guided DFS, option scoring/order, backtracking, canonical checks, exact path reconstruction, provider priority, Kiwix/Live source isolation, cancellation, SSE contracts and request protections remain unchanged. No dataset was downloaded, no environment file was changed, and no commit or push was made.
