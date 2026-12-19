import { ArticleIdentitySchema, type ArticleIdentity } from '@wikipath/shared';
import { z } from 'zod';
import { GraphProviderError } from '../providers/graph-provider.js';

export const WIKIPEDIA_API_ENDPOINT = 'https://en.wikipedia.org/w/api.php';

const LinkMappingSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
});
const PageSchema = z.object({
  pageid: z.number().int().positive().optional(),
  ns: z.number().int(),
  title: z.string().min(1),
  missing: z.boolean().optional(),
});
const ResolutionResponseSchema = z
  .object({
    query: z
      .object({
        normalized: z.array(LinkMappingSchema).optional(),
        redirects: z.array(LinkMappingSchema).optional(),
        pages: z.array(PageSchema),
      })
      .optional(),
    error: z
      .object({ code: z.string().min(1), info: z.string().optional() })
      .optional(),
  })
  .passthrough();

export interface ParsedArticleUrl {
  originalUrl: string;
  requestedTitle: string;
}

export function parseEnglishWikipediaArticleUrl(
  input: string,
): ParsedArticleUrl {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new GraphProviderError(
      'invalid_reference',
      'Enter a valid article URL',
    );
  }

  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'en.wikipedia.org' ||
    url.username !== '' ||
    url.password !== '' ||
    url.port !== '' ||
    !url.pathname.startsWith('/wiki/')
  ) {
    throw new GraphProviderError(
      'invalid_reference',
      'Use an HTTPS article URL on en.wikipedia.org in the /wiki/ format',
    );
  }

  const encodedTitle = url.pathname.slice('/wiki/'.length);
  let requestedTitle: string;
  try {
    requestedTitle = decodeURIComponent(encodedTitle)
      .replaceAll('_', ' ')
      .trim();
  } catch {
    throw new GraphProviderError(
      'invalid_reference',
      'The article URL contains malformed encoding',
    );
  }
  const hasControlCharacter = [...requestedTitle].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint < 0x20 || codePoint === 0x7f;
  });
  if (!requestedTitle || hasControlCharacter) {
    throw new GraphProviderError(
      'invalid_reference',
      'The article URL has an empty or invalid title',
    );
  }

  const unsupportedQuery = [...url.searchParams.keys()].find(
    (key) =>
      !key.toLowerCase().startsWith('utm_') &&
      !['fbclid', 'gclid'].includes(key.toLowerCase()),
  );
  if (unsupportedQuery) {
    throw new GraphProviderError(
      'invalid_reference',
      'Article URLs cannot include query parameters that change the page or revision',
    );
  }

  return { originalUrl: input.trim(), requestedTitle };
}

function normalizeTitle(title: string): string {
  return title.replaceAll('_', ' ').trim();
}

function buildRedirectChain(
  requestedTitle: string,
  canonicalTitle: string,
  mappings: Array<z.infer<typeof LinkMappingSchema>>,
): string[] {
  const chain = [requestedTitle];
  const seen = new Set([normalizeTitle(requestedTitle)]);
  let current = requestedTitle;

  for (let index = 0; index < mappings.length + 1; index += 1) {
    const next = mappings.find(
      (mapping) =>
        mapping.from.replaceAll('_', ' ') === current.replaceAll('_', ' '),
    );
    if (!next) break;
    const nextKey = normalizeTitle(next.to);
    if (seen.has(nextKey)) break;
    seen.add(nextKey);
    chain.push(next.to);
    current = next.to;
  }

  if (normalizeTitle(chain.at(-1) ?? '') !== normalizeTitle(canonicalTitle))
    chain.push(canonicalTitle);
  return chain.length > 1 ? chain : [];
}

function canonicalUrl(title: string): string {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
}

function isTemporaryApiError(code: string): boolean {
  return /maxlag|ratelimit|readonly|internal_api|timeout|http|dbserver|pool/i.test(
    code,
  );
}

export class ArticleResolver {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async resolve(input: string, signal?: AbortSignal): Promise<ArticleIdentity> {
    const parsed = parseEnglishWikipediaArticleUrl(input);
    const params = new URLSearchParams({
      action: 'query',
      prop: 'info',
      inprop: 'url',
      redirects: '1',
      titles: parsed.requestedTitle,
      format: 'json',
      formatversion: '2',
    });
    const endpoint = `${WIKIPEDIA_API_ENDPOINT}?${params.toString()}`;

    let response: Response;
    try {
      response = await this.fetcher(endpoint, {
        method: 'GET',
        redirect: 'error',
        headers: { accept: 'application/json' },
        ...(signal ? { signal } : {}),
      });
    } catch (error) {
      if (
        signal?.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        throw new GraphProviderError(
          'cancelled',
          'Article resolution was cancelled',
          { networkRequests: 1 },
        );
      }
      throw new GraphProviderError(
        'temporary_failure',
        'Wikipedia could not be reached while resolving the article',
        { networkRequests: 1 },
      );
    }

    if (!response.ok) {
      const code =
        response.status === 429 || response.status >= 500
          ? 'temporary_failure'
          : 'invalid_data';
      throw new GraphProviderError(
        code,
        `Wikipedia article resolution returned HTTP ${response.status}`,
        { networkRequests: 1 },
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new GraphProviderError(
        'invalid_data',
        'Wikipedia returned a response that was not valid JSON',
        { networkRequests: 1 },
      );
    }

    const parsedResponse = ResolutionResponseSchema.safeParse(payload);
    if (!parsedResponse.success) {
      throw new GraphProviderError(
        'invalid_data',
        'Wikipedia returned an unexpected article identity response',
        { networkRequests: 1 },
      );
    }
    if (parsedResponse.data.error) {
      const { code, info } = parsedResponse.data.error;
      throw new GraphProviderError(
        isTemporaryApiError(code) ? 'temporary_failure' : 'invalid_data',
        info ?? `Wikipedia API error: ${code}`,
        { networkRequests: 1 },
      );
    }

    const query = parsedResponse.data.query;
    const page = query?.pages[0];
    if (!page) {
      throw new GraphProviderError(
        'invalid_data',
        'Wikipedia did not return a page identity',
        {
          networkRequests: 1,
        },
      );
    }
    if (page.missing || page.pageid === undefined) {
      throw new GraphProviderError(
        'missing_article',
        `Wikipedia article “${parsed.requestedTitle}” does not exist`,
        { networkRequests: 1 },
      );
    }
    if (page.ns !== 0) {
      throw new GraphProviderError(
        'invalid_reference',
        'Both inputs must resolve to main-namespace Wikipedia articles',
        { networkRequests: 1 },
      );
    }

    const mappings = [...(query.normalized ?? []), ...(query.redirects ?? [])];
    return ArticleIdentitySchema.parse({
      pageId: String(page.pageid),
      title: page.title,
      canonicalUrl: canonicalUrl(page.title),
      namespace: 0,
      requestedReference: parsed.originalUrl,
      redirectChain: buildRedirectChain(
        parsed.requestedTitle,
        page.title,
        mappings,
      ),
    });
  }
}
