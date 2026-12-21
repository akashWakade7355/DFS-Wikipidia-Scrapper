import * as cheerio from 'cheerio';
import type { LinkOption } from '@wikipath/shared';

const CONTENT_SELECTOR = '.mw-parser-output';
const EXCLUDED_ANCESTORS = [
  'nav',
  '#toc',
  '#mw-navigation',
  '#catlinks',
  '.mw-editsection',
  '.mw-references-wrap',
  '.reflist',
  '.reference',
  'sup.reference',
  '.navbox',
  '.vertical-navbox',
  '.metadata',
  '.ambox',
  '.sistersitebox',
].join(',');
const ORDERED_CONTENT_ITEMS = 'h1,h2,h3,h4,h5,h6,a[href]';
const NAMESPACE_PREFIX =
  /^(?:special|file|image|media|category|talk|user|wikipedia|help|portal|template|module|draft|timedtext|mediawiki|book|gadget|gadget definition):/i;

export interface ArticleLinkExtraction {
  options: LinkOption[];
  extractionState: 'complete' | 'partial';
  outgoingOptionCount: number | null;
  revisionId: string | null;
  retrievedAt: string | null;
}

export interface ArticleLinkExtractionInput {
  html: string;
  sourcePageId: string;
  sourceTitle: string;
  sourceUrl: string;
  resolveArticleLink?: (
    originalHref: string,
    sourceUrl: string,
  ) => ResolvedArticleLink | null;
  revisionId?: string | number | null;
  retrievedAt?: string | null;
}

export interface ResolvedArticleLink {
  title: string;
  safeClickUrl: string;
  targetReference: string;
}

function normalizedTitleKey(title: string): string {
  const normalized = title.replaceAll('_', ' ').trim();
  return normalized.length
    ? normalized[0]!.toLocaleLowerCase('en-US') + normalized.slice(1)
    : normalized;
}

function titleFromArticleHref(href: string, sourceUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(href, sourceUrl);
  } catch {
    return null;
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'en.wikipedia.org' ||
    url.username ||
    url.password ||
    url.port ||
    !url.pathname.startsWith('/wiki/')
  ) {
    return null;
  }
  if (
    [...url.searchParams.keys()].some(
      (key) =>
        !key.toLowerCase().startsWith('utm_') &&
        !['fbclid', 'gclid'].includes(key.toLowerCase()),
    )
  ) {
    return null;
  }

  try {
    const title = decodeURIComponent(url.pathname.slice('/wiki/'.length))
      .replaceAll('_', ' ')
      .trim();
    if (!title || NAMESPACE_PREFIX.test(title)) return null;
    return title;
  } catch {
    return null;
  }
}

export function extractArticleLinks(
  input: ArticleLinkExtractionInput,
): ArticleLinkExtraction {
  if (!input.html.trim()) {
    return {
      options: [],
      extractionState: 'partial',
      outgoingOptionCount: null,
      revisionId: input.revisionId == null ? null : String(input.revisionId),
      retrievedAt: input.retrievedAt ?? null,
    };
  }

  const $ = cheerio.load(input.html);
  const content = $(CONTENT_SELECTOR).first();
  if (content.length === 0) {
    return {
      options: [],
      extractionState: 'partial',
      outgoingOptionCount: null,
      revisionId: input.revisionId == null ? null : String(input.revisionId),
      retrievedAt: input.retrievedAt ?? null,
    };
  }

  const sourceKey = normalizedTitleKey(input.sourceTitle);
  const seen = new Set<string>([sourceKey]);
  const options: LinkOption[] = [];
  let context: string | null = null;

  content.find(ORDERED_CONTENT_ITEMS).each((_, element) => {
    if (/^h[1-6]$/i.test(element.tagName)) {
      context = $(element).text().replace(/\s+/g, ' ').trim() || null;
      return;
    }
    const anchor = $(element);
    if (anchor.closest(EXCLUDED_ANCESTORS).length > 0) return;
    if (anchor.hasClass('new') || anchor.attr('data-mw')?.includes('redlink'))
      return;

    const originalHref = anchor.attr('href');
    if (!originalHref) return;
    const resolvedLink = input.resolveArticleLink
      ? input.resolveArticleLink(originalHref, input.sourceUrl)
      : null;
    const title = input.resolveArticleLink
      ? resolvedLink?.title
      : titleFromArticleHref(originalHref, input.sourceUrl);
    if (!title || NAMESPACE_PREFIX.test(title)) return;

    const titleKey = normalizedTitleKey(title);
    if (seen.has(titleKey)) return;
    seen.add(titleKey);

    let safeClickUrl = resolvedLink?.safeClickUrl;
    try {
      safeClickUrl ??= new URL(originalHref, input.sourceUrl).href;
    } catch {
      return;
    }

    const label = anchor.text().replace(/\s+/g, ' ').trim();
    const ariaLabel = anchor.attr('aria-label')?.trim();
    const orderIndex = options.length;
    options.push({
      optionId: `${input.sourcePageId}:${orderIndex}`,
      sourceId: input.sourcePageId,
      orderIndex,
      originalHref,
      safeClickUrl,
      observedLabel: label || ariaLabel || null,
      context,
      targetReference: resolvedLink?.targetReference ?? safeClickUrl,
      targetPageId: null,
      redirectChain: [],
      status: 'pending',
    });
  });

  return {
    options,
    extractionState: 'complete',
    outgoingOptionCount: options.length,
    revisionId: input.revisionId == null ? null : String(input.revisionId),
    retrievedAt: input.retrievedAt ?? null,
  };
}
