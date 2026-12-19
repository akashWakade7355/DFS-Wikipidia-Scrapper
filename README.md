# WikiPath

A local-first educational English Wikipedia graph explorer using strict depth-first search. The current foundation is fixture-first; live Wikipedia access is not implemented or enabled.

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

## Quality checks

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Browser test structure is configured with Playwright. Install its Chromium runtime once with `npm run test:e2e:install`, then run `npm run test:e2e`.

No live crawling, deployment, or persistent storage is part of the current implementation scope.
