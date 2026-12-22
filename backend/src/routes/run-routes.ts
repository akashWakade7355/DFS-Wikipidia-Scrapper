import express from 'express';
import type { NextFunction, Request, Response, Router } from 'express';
import {
  ApiErrorSchema,
  OpaqueJobIdSchema,
  PageQuerySchema,
  StartSearchRequestSchema,
  type ErrorCode,
  type TraversalEvent,
} from '@wikipath/shared';
import { RunStoreError } from '../services/in-memory-run-store.js';
import type { LocalSessionManager } from '../services/local-session-manager.js';
import { SearchManagerError } from '../services/search-manager.js';
import type { SearchManager } from '../services/search-manager.js';

interface SseFrame {
  body: string;
  sequence: number | null;
  terminal: boolean;
  bytes: number;
}

function traversalFrame(event: TraversalEvent): string {
  return `id: ${event.sequence}\nevent: ${event.kind}\ndata: ${JSON.stringify(event)}\n\n`;
}

function sendError(
  response: Response,
  status: number,
  code: ErrorCode,
  message: string,
  details?: Record<string, unknown>,
): void {
  response
    .status(status)
    .json(
      ApiErrorSchema.parse({ code, message, ...(details ? { details } : {}) }),
    );
}

function mapError(response: Response, error: unknown): void {
  if (error instanceof RunStoreError) {
    const statusByCode = {
      not_found: 404,
      expired: 410,
      forbidden: 403,
      resource_limit: 429,
      invalid_cursor: 400,
      conflict: 409,
    } as const;
    const codeByError = {
      not_found: 'not_found',
      expired: 'expired',
      forbidden: 'invalid_request',
      resource_limit: 'resource_limit',
      invalid_cursor: 'invalid_request',
      conflict: 'invalid_request',
    } as const;
    sendError(
      response,
      statusByCode[error.code],
      codeByError[error.code],
      error.message,
    );
    return;
  }
  if (error instanceof SearchManagerError) {
    const statusByCode = {
      invalid_input: 400,
      active_job_exists: 409,
      provider_unavailable: 503,
    } as const;
    const codeByError = {
      invalid_input: 'invalid_input',
      active_job_exists: 'active_job_exists',
      provider_unavailable: 'provider_failure',
    } as const;
    sendError(
      response,
      statusByCode[error.code],
      codeByError[error.code],
      error.message,
      error.details && Array.isArray(error.details)
        ? { issues: error.details }
        : undefined,
    );
    return;
  }
  sendError(
    response,
    500,
    'provider_failure',
    'The request could not be completed',
  );
}

function requestOwner(response: Response): string {
  const ownerId = response.locals['ownerId'];
  if (typeof ownerId !== 'string') {
    throw new Error('Request session was not initialized');
  }
  return ownerId;
}

function validateLocalMutationOrigin(
  request: Request,
  response: Response,
): boolean {
  const origin = request.get('origin');
  const requestHost = request.get('host');
  if (!origin || !requestHost) {
    sendError(
      response,
      403,
      'invalid_request',
      'Mutating requests require a same-origin Origin header',
    );
    return false;
  }
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    sendError(
      response,
      403,
      'invalid_request',
      'The request origin is invalid',
    );
    return false;
  }
  const host = requestHost.toLowerCase();
  const allowedHost = ['localhost', '127.0.0.1', '::1'].includes(
    request.hostname.toLowerCase(),
  );
  const sameOrigin = `${request.protocol}://${host}` === originUrl.origin;
  if (
    !allowedHost ||
    !sameOrigin ||
    request.get('sec-fetch-site') === 'cross-site'
  ) {
    sendError(
      response,
      403,
      'invalid_request',
      'Cross-origin requests are not allowed',
    );
    return false;
  }
  return true;
}

export function createRunRouter(
  manager: SearchManager,
  sessions: LocalSessionManager,
): Router {
  const router = express.Router();
  router.use(express.json({ limit: '8kb', strict: true }));

  router.get('/session', (request, response) => {
    sessions.getOrCreate(request, response);
    response.setHeader('Cache-Control', 'no-store');
    response.json({ ready: true });
  });

  router.use((request, response, next) => {
    try {
      response.locals['ownerId'] = sessions.getOrCreate(request, response);
      response.setHeader('Cache-Control', 'no-store');
      next();
    } catch {
      sendError(
        response,
        503,
        'resource_limit',
        'Local session capacity is full',
      );
    }
  });

  router.post('/runs', (request, response) => {
    if (!validateLocalMutationOrigin(request, response)) return;
    const parsed = StartSearchRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(response, 400, 'invalid_input', 'Search inputs are invalid', {
        issues: parsed.error.issues,
      });
      return;
    }
    try {
      const handle = manager.start(
        {
          sourceUrl: parsed.data.sourceUrl,
          targetUrl: parsed.data.targetUrl,
          maxArticles: parsed.data.maxArticles,
          traversalMode: parsed.data.traversalMode,
        },
        requestOwner(response),
      );
      response.status(202).json({ job: handle.job });
    } catch (error) {
      mapError(response, error);
    }
  });

  router.get('/runs/:jobId', (request, response) => {
    const parsedId = OpaqueJobIdSchema.safeParse(request.params['jobId']);
    if (!parsedId.success) {
      sendError(response, 400, 'invalid_request', 'The run ID is invalid');
      return;
    }
    try {
      response.json({
        job: manager.getJob(parsedId.data, requestOwner(response)),
      });
    } catch (error) {
      mapError(response, error);
    }
  });

  router.post('/runs/:jobId/cancel', (request, response) => {
    if (!validateLocalMutationOrigin(request, response)) return;
    const parsedId = OpaqueJobIdSchema.safeParse(request.params['jobId']);
    if (!parsedId.success) {
      sendError(response, 400, 'invalid_request', 'The run ID is invalid');
      return;
    }
    try {
      const ownerId = requestOwner(response);
      const cancelled = manager.cancel(parsedId.data, ownerId);
      response.json({ cancelled, job: manager.getJob(parsedId.data, ownerId) });
    } catch (error) {
      mapError(response, error);
    }
  });

  router.get('/runs/:jobId/tree', (request, response) => {
    const parsedId = OpaqueJobIdSchema.safeParse(request.params['jobId']);
    const pageQuery = PageQuerySchema.safeParse(request.query);
    if (!parsedId.success || !pageQuery.success) {
      sendError(
        response,
        400,
        'invalid_request',
        'Run ID or page query is invalid',
      );
      return;
    }
    try {
      const ownerId = requestOwner(response);
      const page = manager.store.page(
        parsedId.data,
        ownerId,
        'nodes',
        pageQuery.data,
      );
      response.json({
        state: manager.getJob(parsedId.data, ownerId).state,
        ...page,
      });
    } catch (error) {
      mapError(response, error);
    }
  });

  router.get('/runs/:jobId/nodes/:nodeId/options', (request, response) => {
    const parsedId = OpaqueJobIdSchema.safeParse(request.params['jobId']);
    const nodeId = request.params['nodeId'];
    const pageQuery = PageQuerySchema.safeParse(request.query);
    if (
      !parsedId.success ||
      typeof nodeId !== 'string' ||
      nodeId.length < 1 ||
      nodeId.length > 128 ||
      !pageQuery.success
    ) {
      sendError(
        response,
        400,
        'invalid_request',
        'Run, node or page query is invalid',
      );
      return;
    }
    try {
      const page = manager.store.page(
        parsedId.data,
        requestOwner(response),
        'options',
        {
          ...pageQuery.data,
          nodeId,
        },
      );
      response.json(page);
    } catch (error) {
      mapError(response, error);
    }
  });

  router.get('/runs/:jobId/history', (request, response) => {
    const parsedId = OpaqueJobIdSchema.safeParse(request.params['jobId']);
    const afterValue = request.query['after'];
    if (afterValue !== undefined) {
      const paging = PageQuerySchema.safeParse({
        limit: request.query['limit'],
      });
      const afterSequence =
        typeof afterValue === 'string' && /^\d+$/.test(afterValue)
          ? Number(afterValue)
          : Number.NaN;
      if (
        !parsedId.success ||
        !paging.success ||
        !Number.isSafeInteger(afterSequence)
      ) {
        sendError(
          response,
          400,
          'invalid_request',
          'Run ID, event sequence or page size is invalid',
        );
        return;
      }
      try {
        const ownerId = requestOwner(response);
        const latestSequence = manager.store.getLatestEventSequence(
          parsedId.data,
          ownerId,
        );
        const window = manager.store.readEventWindow(
          parsedId.data,
          ownerId,
          afterSequence,
          latestSequence,
          paging.data.limit,
        );
        response.json({
          items: window.items,
          nextSequence: window.hasMore ? window.lastSequence : null,
          latestSequence,
        });
      } catch (error) {
        mapError(response, error);
      }
      return;
    }
    const pageQuery = PageQuerySchema.safeParse(request.query);
    if (!parsedId.success || !pageQuery.success) {
      sendError(
        response,
        400,
        'invalid_request',
        'Run ID or page query is invalid',
      );
      return;
    }
    try {
      const page = manager.store.page(
        parsedId.data,
        requestOwner(response),
        'events',
        pageQuery.data,
      );
      response.json(page);
    } catch (error) {
      mapError(response, error);
    }
  });

  router.get('/runs/:jobId/path', (request, response) => {
    const parsedId = OpaqueJobIdSchema.safeParse(request.params['jobId']);
    const pageQuery = PageQuerySchema.safeParse(request.query);
    if (!parsedId.success || !pageQuery.success) {
      sendError(
        response,
        400,
        'invalid_request',
        'Run ID or page query is invalid',
      );
      return;
    }
    try {
      const ownerId = requestOwner(response);
      const summary = manager.getPathSummary(parsedId.data, ownerId);
      if (!summary) {
        const job = manager.getJob(parsedId.data, ownerId);
        sendError(
          response,
          409,
          'path_unavailable',
          'A verified navigation path is unavailable for this run',
          { status: job.state },
        );
        return;
      }
      const steps = manager.store.page(
        parsedId.data,
        ownerId,
        'path',
        pageQuery.data,
      );
      response.json({ ...summary, steps });
    } catch (error) {
      mapError(response, error);
    }
  });

  router.get('/runs/:jobId/events', (request, response) => {
    const parsedId = OpaqueJobIdSchema.safeParse(request.params['jobId']);
    const lastEventHeader = request.get('last-event-id');
    const afterQuery = request.query['after'];
    const requestedAfter =
      typeof afterQuery === 'string' && /^\d+$/.test(afterQuery)
        ? Number(afterQuery)
        : afterQuery === undefined
          ? 0
          : Number.NaN;
    const lastEventId =
      lastEventHeader === undefined || lastEventHeader === ''
        ? requestedAfter
        : /^\d+$/.test(lastEventHeader)
          ? Number(lastEventHeader)
          : Number.NaN;
    if (
      !parsedId.success ||
      !Number.isSafeInteger(lastEventId) ||
      lastEventId < 0
    ) {
      sendError(
        response,
        400,
        'invalid_request',
        'Run ID or Last-Event-ID is invalid',
      );
      return;
    }

    const jobId = parsedId.data;
    const ownerId = requestOwner(response);
    let unsubscribe = () => {};
    let closed = false;
    let blocked = false;
    let endAfterQueue = false;
    let highestQueuedSequence = lastEventId;
    let queuedBytes = 0;
    const pending: SseFrame[] = [];
    let heartbeat: NodeJS.Timeout | undefined;

    const cleanup = () => {
      if (heartbeat) clearInterval(heartbeat);
      unsubscribe();
    };
    const endStream = () => {
      if (closed) return;
      closed = true;
      cleanup();
      if (!response.writableEnded) response.end();
    };
    const drain = () => {
      if (closed || blocked) return;
      while (pending.length > 0) {
        const frame = pending.shift();
        if (!frame) break;
        queuedBytes -= frame.bytes;
        const writable = response.write(frame.body);
        if (frame.sequence !== null) {
          highestQueuedSequence = Math.max(
            highestQueuedSequence,
            frame.sequence,
          );
        }
        if (frame.terminal) endAfterQueue = true;
        if (!writable) {
          blocked = true;
          return;
        }
      }
      if (endAfterQueue) endStream();
    };
    const queueFrame = (
      body: string,
      sequence: number | null = null,
      terminal = false,
    ) => {
      if (closed || endAfterQueue) return;
      if (sequence !== null && sequence <= highestQueuedSequence) return;
      const bytes = Buffer.byteLength(body, 'utf8');
      if (bytes > 64_000 && sequence !== null && !response.writableEnded) {
        response.write(
          `event: sync_required\ndata: ${JSON.stringify({ reason: 'event_exceeds_stream_limit', sequence, historyUrl: `/api/runs/${jobId}/history` })}\n\n`,
        );
        endStream();
        return;
      }
      if (pending.length >= 100 || queuedBytes + bytes > 512_000) {
        endStream();
        return;
      }
      pending.push({ body, sequence, terminal, bytes });
      queuedBytes += bytes;
      if (sequence !== null) highestQueuedSequence = sequence;
      drain();
    };
    const listener = (event: TraversalEvent) => {
      queueFrame(
        traversalFrame(event),
        event.sequence,
        event.kind === 'run_finished',
      );
    };

    try {
      unsubscribe = manager.subscribe(jobId, ownerId, listener);
      const job = manager.getJob(jobId, ownerId);
      const snapshotSequence = manager.store.getLatestEventSequence(
        jobId,
        ownerId,
      );
      response.status(200);
      response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      response.setHeader('Cache-Control', 'no-cache, no-transform');
      response.setHeader('Connection', 'keep-alive');
      response.setHeader('X-Accel-Buffering', 'no');
      response.flushHeaders();
      response.write('retry: 5000\n\n');
      queueFrame(
        `event: snapshot\ndata: ${JSON.stringify({ job, latestSequence: snapshotSequence })}\n\n`,
      );

      if (lastEventId > snapshotSequence) {
        queueFrame(
          `event: sync_required\ndata: ${JSON.stringify({ reason: 'client_ahead_of_server', latestSequence: snapshotSequence })}\n\n`,
        );
        highestQueuedSequence = snapshotSequence;
      } else if (snapshotSequence - lastEventId > 500) {
        queueFrame(
          `event: sync_required\ndata: ${JSON.stringify({ reason: 'replay_window_exceeded', latestSequence: snapshotSequence, historyUrl: `/api/runs/${jobId}/history` })}\n\n`,
        );
        highestQueuedSequence = snapshotSequence;
      } else {
        let replaySequence = lastEventId;
        while (replaySequence < snapshotSequence && !closed) {
          const page = manager.store.readEventWindow(
            jobId,
            ownerId,
            replaySequence,
            snapshotSequence,
            200,
          );
          if (page.items.length === 0) break;
          for (const event of page.items) {
            queueFrame(
              traversalFrame(event),
              event.sequence,
              event.kind === 'run_finished',
            );
          }
          replaySequence = page.lastSequence;
        }
      }

      const isTerminal = !['validating', 'running'].includes(job.state);
      if (isTerminal) endAfterQueue = true;
      else {
        heartbeat = setInterval(() => {
          if (!blocked) queueFrame(': heartbeat\n\n');
        }, 15_000);
        heartbeat.unref();
      }
      response.on('drain', () => {
        blocked = false;
        drain();
      });
      response.on('close', endStream);
      drain();
    } catch (error) {
      cleanup();
      if (response.headersSent) {
        endStream();
      } else {
        mapError(response, error);
      }
    }
  });

  router.use((_request, response) => {
    sendError(response, 404, 'not_found', 'The API route was not found');
  });

  router.use(
    (
      error: unknown,
      _request: Request,
      response: Response,
      next: NextFunction,
    ) => {
      void next;
      if (
        typeof error === 'object' &&
        error !== null &&
        'type' in error &&
        error.type === 'entity.too.large'
      ) {
        sendError(
          response,
          413,
          'resource_limit',
          'The request body is too large',
        );
        return;
      }
      if (error instanceof SyntaxError) {
        sendError(
          response,
          400,
          'invalid_request',
          'The JSON request body is invalid',
        );
        return;
      }
      mapError(response, error);
    },
  );

  return router;
}
