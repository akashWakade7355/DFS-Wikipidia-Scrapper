# WikiPath

A local-first educational English Wikipedia graph explorer using strict depth-first search. The backend and shared contracts are implemented; the frontend is not yet in scope. Fixture runs work by default, and live Wikipedia access is disabled until an operator contact is configured.

## Requirements

- Node.js 24.x
- npm 11.x

## Setup

```sh
npm install
cp .env.example .env
npm run dev
```

The API listens on `http://127.0.0.1:3001`; Vite serves the frontend on `http://127.0.0.1:5173` and proxies `/api` to the API.

## Backend API

Initialize the anonymous browser session with `GET /api/session` and retain its cookie. Start a run with a same-origin `POST /api/runs` containing both article URLs and the article budget:

```json
{
  "sourceUrl": "https://en.wikipedia.org/wiki/Film",
  "targetUrl": "https://en.wikipedia.org/wiki/Marvel_Comics",
  "maxArticles": 1000
}
```

The provider defaults to `fixture`; runs report that source explicitly. The API returns `202` and a job ID. Read `GET /api/runs/:jobId` for status, `/tree`, `/nodes/:nodeId/options`, `/history`, and `/path` for bounded, paged recorded results. Subscribe to `/events` for ordered Server-Sent Events; reconnect with the `Last-Event-ID` header. Cancel with same-origin `POST /api/runs/:jobId/cancel`. Keep the session cookie on every request. Mutation requests require a matching local `Origin` header.

Live mode is intentionally disabled by default. A real project contact email has not yet been supplied. After configuring a contact, set `WIKIPATH_WIKIMEDIA_CONTACT` and explicitly set `WIKIPATH_WIKIMEDIA_LIVE=true` in `.env`; restart the backend. Configuration refuses to enable live requests without the contact. The backend serializes requests and applies conservative request, time, response-size, retry and cache limits. Do not use large live crawls for validation; use fixtures instead.

## Quality checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Browser test structure is configured with Playwright. Install its Chromium runtime once with `npm run test:e2e:install`, then run `npm run test:e2e`.

No public deployment or persistent storage is part of the current implementation scope. Run history and cache are in memory and expire; restart the backend to clear them.
