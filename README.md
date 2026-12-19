# WikiPath

A local-first educational English Wikipedia graph explorer using strict depth-first search. The React frontend connects to the Express REST/SSE backend and displays fixture-backed or live traversal progress, the DFS tree and the exact path.

## Requirements

- Node.js 24.x
- npm 11.x

## Setup

```sh
npm install
cp .env.example .env
npm run dev
```

Open the application at **http://127.0.0.1:5173**. The API listens on `http://127.0.0.1:3001`; Vite proxies `/api` to the API. The form starts in Fixture demo mode, which searches the labelled synthetic graph and sends no Wikipedia requests. Select **Live Wikipedia** to search real article URLs. Both URL fields start empty and require an explicit Start search action.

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

The provider defaults to `fixture`; runs report that source explicitly. The API returns `202` and a job ID. Read `GET /api/runs/:jobId` for status, `/tree`, `/nodes/:nodeId/options`, `/history`, and `/path` for bounded, paged recorded results. Subscribe to `/events` for ordered Server-Sent Events; reconnect with the `Last-Event-ID` header. Cancel with same-origin `POST /api/runs/:jobId/cancel`. Keep the session cookie on every request. Mutation requests require a matching local `Origin` header.

Live mode is disabled by default in `.env.example`. To enable it locally, set `WIKIPATH_WIKIMEDIA_CONTACT` to the project contact email and `WIKIPATH_WIKIMEDIA_LIVE=true` in the ignored root `.env`, then restart the backend. Configuration refuses live mode without the contact. The form reports the active live limits before Start: one active live run, at most 100 API requests per run, one request at a time, at least one second between requests, a 15-second request timeout, a three-minute run cap, bounded responses, retries and a small cache. The article budget does not grant permission to make that many requests. Keep real runs small; use fixtures for large deterministic searches.

## Quality checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Browser tests use Playwright. Install its Chromium runtime once with `npm run test:e2e:install`, then run `npm run test:e2e`.

No public deployment or persistent storage is part of the current implementation scope. Run history and cache are in memory and expire; restart the backend to clear them.
