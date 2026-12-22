import { performance } from 'node:perf_hooks';
import * as cheerio from 'cheerio';
import type { LinkOption } from '@wikipath/shared';
import {
  parseEnglishWikipediaArticleUrl,
  type ParsedArticleUrl,
} from '../services/article-resolver.js';
import { extractArticleLinks } from '../services/article-link-extractor.js';
import type { ResolvedArticleLink } from '../services/article-link-extractor.js';

export type KiwixPrototypeErrorCode =
  | 'invalid_reference'
  | 'missing_article'
  | 'temporary_failure'
  | 'timeout'
  | 'cancelled'
  | 'resource_limit'
  | 'invalid_data';

export class KiwixPrototypeError extends Error {
  constructor(
    readonly code: KiwixPrototypeErrorCode,
    message: string,
    public httpRequests = 0,
  ) {
    super(message);
    this.name = 'KiwixPrototypeError';
  }
}

export interface KiwixPrototypeOptions {
  baseUrl?: string;
  bookName: string;
  timeoutMs?: number;
  maxResponseBytes?: number;
  maxRedirects?: number;
  fetcher?: typeof fetch;
}

export interface KiwixPrototypeObservation {
  bookName: string;
  requestedTitle: string;
  canonicalTitle: string;
  articleUrl: string;
  contentPath: string;
  redirectUrls: string[];
  redirectChain: string[];
  options: LinkOption[];
  extractionState: 'complete' | 'partial';
  outgoingOptionCount: number | null;
  revisionId: null;
  retrievedAt: string;
  httpRequests: number;
  retrievalMs: number;
  parsingMs: number;
  totalMs: number;
}

export interface KiwixPrototypeIdentity {
  bookName: string;
  requestedTitle: string;
  canonicalTitle: string;
  articleUrl: string;
  contentPath: string;
  redirectUrls: string[];
  redirectChain: string[];
  httpRequests: number;
  retrievalMs: number;
}

interface RetrievedHtml {
  html: string;
  finalUrl: URL;
  redirectUrls: string[];
  httpRequests: number;
  retrievalMs: number;
}

function normalizeTitle(title: string): string {
  return title.replaceAll('_', ' ').replace(/\s+/g, ' ').trim();
}

function wikipediaUrl(title: string): string {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
}

function titleFromKiwixContentUrl(
  url: URL,
  contentPrefix: string,
): string | null {
  if (url.search || url.pathname.startsWith(`${contentPrefix}_`)) return null;
  if (!url.pathname.startsWith(`${contentPrefix}/`)) return null;
  const path = url.pathname.slice(contentPrefix.length + 1);
  if (!path || path.startsWith('_')) return null;
  try {
    return normalizeTitle(decodeURIComponent(path));
  } catch {
    return null;
  }
}

function articleLinkResolver(
  baseOrigin: string,
  contentPrefix: string,
): (originalHref: string, sourceUrl: string) => ResolvedArticleLink | null {
  return (originalHref, sourceUrl) => {
    let url: URL;
    try {
      url = new URL(originalHref, sourceUrl);
    } catch {
      return null;
    }
    if (url.username || url.password) return null;

    if (url.origin === baseOrigin) {
      const title = titleFromKiwixContentUrl(url, contentPrefix);
      return title
        ? {
            title,
            safeClickUrl: url.href,
            targetReference: url.href,
          }
        : null;
    }

    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'en.wikipedia.org' ||
      url.port !== '' ||
      !url.pathname.startsWith('/wiki/') ||
      [...url.searchParams.keys()].some(
        (key) =>
          !key.toLowerCase().startsWith('utm_') &&
          !['fbclid', 'gclid'].includes(key.toLowerCase()),
      )
    ) {
      return null;
    }
    try {
      const title = normalizeTitle(
        decodeURIComponent(url.pathname.slice('/wiki/'.length)),
      );
      if (!title) return null;
      return {
        title,
        safeClickUrl: url.href,
        targetReference: url.href,
      };
    } catch {
      return null;
    }
  };
}

async function readBoundedText(
  response: Response,
  maxResponseBytes: number,
  signal: AbortSignal,
): Promise<string> {
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxResponseBytes) {
    await response.body?.cancel();
    throw new KiwixPrototypeError(
      'resource_limit',
      `Kiwix article exceeded the ${maxResponseBytes}-byte response limit`,
    );
  }
  if (!response.body) {
    throw new KiwixPrototypeError(
      'invalid_data',
      'Kiwix returned an empty article response',
    );
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxResponseBytes) {
        await reader.cancel();
        throw new KiwixPrototypeError(
          'resource_limit',
          `Kiwix article exceeded the ${maxResponseBytes}-byte response limit`,
        );
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof KiwixPrototypeError) throw error;
    if (signal.aborted) throw error;
    throw new KiwixPrototypeError(
      'temporary_failure',
      'Kiwix article response could not be read',
    );
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export class KiwixPrototypeProvider {
  private readonly baseUrl: URL;
  private readonly bookName: string;
  private readonly contentPrefix: string;
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;
  private readonly maxRedirects: number;
  private readonly fetcher: typeof fetch;
  private httpRequests = 0;

  get httpRequestsMade(): number {
    return this.httpRequests;
  }

  constructor(options: KiwixPrototypeOptions) {
    if (!/^[a-z0-9_-]+$/i.test(options.bookName)) {
      throw new TypeError('Kiwix book name contains unsupported characters');
    }
    this.baseUrl = new URL(options.baseUrl ?? 'http://127.0.0.1:8179');
    if (
      this.baseUrl.protocol !== 'http:' ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(this.baseUrl.hostname) ||
      this.baseUrl.username ||
      this.baseUrl.password ||
      (this.baseUrl.pathname !== '/' && this.baseUrl.pathname !== '') ||
      this.baseUrl.search ||
      this.baseUrl.hash
    ) {
      throw new TypeError('Kiwix prototype must use an HTTP loopback address');
    }
    this.baseUrl.pathname = this.baseUrl.pathname.replace(/\/+$/, '') || '/';
    this.bookName = options.bookName;
    this.contentPrefix = `/content/${options.bookName}`;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxResponseBytes = options.maxResponseBytes ?? 5_000_000;
    this.maxRedirects = options.maxRedirects ?? 5;
    this.fetcher = options.fetcher ?? fetch;
    if (
      !Number.isInteger(this.timeoutMs) ||
      this.timeoutMs <= 0 ||
      !Number.isInteger(this.maxResponseBytes) ||
      this.maxResponseBytes <= 0 ||
      !Number.isInteger(this.maxRedirects) ||
      this.maxRedirects < 0
    ) {
      throw new TypeError('Kiwix prototype limits must be positive integers');
    }
  }

  async getArticle(
    reference: string,
    signal?: AbortSignal,
  ): Promise<KiwixPrototypeObservation> {
    let parsed: ParsedArticleUrl;
    try {
      parsed = parseEnglishWikipediaArticleUrl(reference);
    } catch (error) {
      throw new KiwixPrototypeError(
        'invalid_reference',
        error instanceof Error ? error.message : 'Invalid article reference',
      );
    }

    const totalStartedAt = performance.now();
    const retrieved = await this.retrieve(parsed, signal);
    const parsingStartedAt = performance.now();
    const $ = cheerio.load(retrieved.html);
    const heading = $('#firstHeading').first().text().trim();
    if (!heading) {
      throw new KiwixPrototypeError(
        'invalid_data',
        'Kiwix article did not contain an observed canonical heading',
        retrieved.httpRequests,
      );
    }
    const finalContentPath = retrieved.finalUrl.pathname.slice(
      this.contentPrefix.length + 1,
    );
    const canonicalTitle = normalizeTitle(heading);
    const articleUrl = wikipediaUrl(canonicalTitle);
    const redirectTitles = [
      parsed.requestedTitle,
      ...retrieved.redirectUrls
        .map((value) =>
          titleFromKiwixContentUrl(new URL(value), this.contentPrefix),
        )
        .filter((value): value is string => value !== null),
    ];
    const redirectChain = redirectTitles
      .map(normalizeTitle)
      .filter(
        (title, index, values) =>
          title && title !== canonicalTitle && values.indexOf(title) === index,
      );
    if (
      normalizeTitle(parsed.requestedTitle) !== canonicalTitle &&
      redirectTitles.some((title) => normalizeTitle(title) === canonicalTitle)
    ) {
      redirectChain.push(canonicalTitle);
    }

    const extracted = extractArticleLinks({
      html: retrieved.html,
      sourcePageId: finalContentPath,
      sourceTitle: canonicalTitle,
      sourceUrl: retrieved.finalUrl.href,
      resolveArticleLink: articleLinkResolver(
        this.baseUrl.origin,
        this.contentPrefix,
      ),
      retrievedAt: new Date().toISOString(),
    });
    const parsingMs = performance.now() - parsingStartedAt;
    return {
      bookName: this.bookName,
      requestedTitle: parsed.requestedTitle,
      canonicalTitle,
      articleUrl,
      contentPath: finalContentPath,
      redirectUrls: retrieved.redirectUrls,
      options: extracted.options,
      extractionState: extracted.extractionState,
      outgoingOptionCount: extracted.outgoingOptionCount,
      revisionId: null,
      retrievedAt: new Date().toISOString(),
      httpRequests: retrieved.httpRequests,
      retrievalMs: retrieved.retrievalMs,
      parsingMs,
      totalMs: performance.now() - totalStartedAt,
      redirectChain: redirectChain.length > 1 ? redirectChain : [],
    };
  }

  async resolveArticle(
    reference: string,
    signal?: AbortSignal,
  ): Promise<KiwixPrototypeIdentity> {
    let parsed: ParsedArticleUrl;
    try {
      parsed = parseEnglishWikipediaArticleUrl(reference);
    } catch (error) {
      throw new KiwixPrototypeError(
        'invalid_reference',
        error instanceof Error ? error.message : 'Invalid article reference',
      );
    }
    const retrieved = await this.retrieve(parsed, signal, 'HEAD');
    const contentPath = retrieved.finalUrl.pathname.slice(
      this.contentPrefix.length + 1,
    );
    const canonicalTitle = titleFromKiwixContentUrl(
      retrieved.finalUrl,
      this.contentPrefix,
    );
    if (!contentPath || !canonicalTitle) {
      throw new KiwixPrototypeError(
        'invalid_data',
        'Kiwix did not return a canonical article location',
        retrieved.httpRequests,
      );
    }
    const redirectTitles = [
      parsed.requestedTitle,
      ...retrieved.redirectUrls
        .map((value) =>
          titleFromKiwixContentUrl(new URL(value), this.contentPrefix),
        )
        .filter((value): value is string => value !== null),
    ];
    const redirectChain = redirectTitles
      .map(normalizeTitle)
      .filter(
        (title, index, values) =>
          title && title !== canonicalTitle && values.indexOf(title) === index,
      );
    if (
      normalizeTitle(parsed.requestedTitle) !== canonicalTitle &&
      redirectTitles.some((title) => normalizeTitle(title) === canonicalTitle)
    ) {
      redirectChain.push(canonicalTitle);
    }
    return {
      bookName: this.bookName,
      requestedTitle: parsed.requestedTitle,
      canonicalTitle,
      articleUrl: wikipediaUrl(canonicalTitle),
      contentPath,
      redirectUrls: retrieved.redirectUrls,
      redirectChain: redirectChain.length > 1 ? redirectChain : [],
      httpRequests: retrieved.httpRequests,
      retrievalMs: retrieved.retrievalMs,
    };
  }

  private async retrieve(
    parsed: ParsedArticleUrl,
    externalSignal?: AbortSignal,
    method: 'GET' | 'HEAD' = 'GET',
  ): Promise<RetrievedHtml> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort('timeout'), this.timeoutMs);
    const relayAbort = () => controller.abort(externalSignal?.reason);
    externalSignal?.addEventListener('abort', relayAbort, { once: true });
    const startedAt = performance.now();
    const requestUrl = new URL(
      `${this.contentPrefix}/${encodeURIComponent(parsed.requestedTitle.replaceAll(' ', '_'))}`,
      this.baseUrl,
    );
    const redirects: string[] = [];
    let currentUrl = requestUrl;
    let httpRequests = 0;
    try {
      for (
        let redirectCount = 0;
        redirectCount <= this.maxRedirects;
        redirectCount += 1
      ) {
        if (controller.signal.aborted) {
          this.throwAbortError(externalSignal, true);
        }
        let response: Response;
        try {
          this.httpRequests += 1;
          response = await this.fetcher(currentUrl.href, {
            method,
            redirect: 'manual',
            headers: { accept: 'text/html' },
            signal: controller.signal,
          });
          httpRequests += 1;
        } catch {
          this.throwAbortError(externalSignal);
          if (controller.signal.aborted) this.throwAbortError(undefined, true);
          throw new KiwixPrototypeError(
            'temporary_failure',
            'The local Kiwix service could not be reached',
          );
        }

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          if (!location || redirectCount === this.maxRedirects) {
            throw new KiwixPrototypeError(
              'invalid_data',
              'Kiwix returned an invalid or excessive redirect chain',
            );
          }
          const nextUrl = new URL(location, currentUrl);
          if (
            nextUrl.origin !== this.baseUrl.origin ||
            !nextUrl.pathname.startsWith(`${this.contentPrefix}/`) ||
            nextUrl.search
          ) {
            throw new KiwixPrototypeError(
              'invalid_data',
              'Kiwix attempted to redirect outside the configured local archive',
            );
          }
          redirects.push(nextUrl.href);
          currentUrl = nextUrl;
          continue;
        }
        if (response.status === 404) {
          throw new KiwixPrototypeError(
            'missing_article',
            `The Kiwix archive does not contain “${parsed.requestedTitle}”`,
          );
        }
        if (!response.ok) {
          throw new KiwixPrototypeError(
            'temporary_failure',
            `Kiwix returned HTTP ${response.status}`,
          );
        }
        const contentType = response.headers.get('content-type') ?? '';
        if (!contentType.toLowerCase().includes('text/html')) {
          throw new KiwixPrototypeError(
            'invalid_data',
            'Kiwix returned a non-HTML article response',
          );
        }
        const html =
          method === 'HEAD'
            ? ''
            : await readBoundedText(
                response,
                this.maxResponseBytes,
                controller.signal,
              );
        return {
          html,
          finalUrl: currentUrl,
          redirectUrls: redirects,
          httpRequests,
          retrievalMs: performance.now() - startedAt,
        };
      }
      throw new KiwixPrototypeError(
        'invalid_data',
        'Kiwix redirect handling did not produce an article',
      );
    } catch (error) {
      if (error instanceof KiwixPrototypeError) {
        error.httpRequests = httpRequests;
        throw error;
      }
      this.throwAbortError(externalSignal);
      if (controller.signal.aborted) this.throwAbortError(undefined, true);
      throw new KiwixPrototypeError(
        'temporary_failure',
        'The local Kiwix article request failed',
      );
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', relayAbort);
    }
  }

  private throwAbortError(
    externalSignal?: AbortSignal,
    timedOut = false,
  ): void {
    if (externalSignal?.aborted) {
      throw new KiwixPrototypeError(
        'cancelled',
        'Kiwix article retrieval was cancelled',
      );
    }
    if (timedOut) {
      throw new KiwixPrototypeError(
        'timeout',
        `Kiwix article retrieval exceeded ${this.timeoutMs} ms`,
      );
    }
  }
}
