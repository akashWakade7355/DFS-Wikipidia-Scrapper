import { describe, expect, it } from 'vitest';
import { extractArticleLinks } from '../src/services/article-link-extractor.js';

const baseInput = {
  sourcePageId: '10',
  sourceTitle: 'Source article',
  sourceUrl: 'https://en.wikipedia.org/wiki/Source_article',
  revisionId: 1234,
  retrievedAt: '2026-12-19T10:00:00.000Z',
};

describe('ordered article link extraction', () => {
  it('retains eligible links in DOM order, including content tables', () => {
    const result = extractArticleLinks({
      ...baseInput,
      html: `<div class="mw-parser-output">
        <h2>History</h2><p><a href="/wiki/First">First <b>article</b></a>
        <a href="/wiki/Second#Overview" aria-label="Second page">Second</a></p>
        <table><tr><td><a href="/wiki/Table_article">Table entry</a></td></tr></table>
      </div>`,
    });

    expect(result.extractionState).toBe('complete');
    expect(result.outgoingOptionCount).toBe(3);
    expect(result.options.map((option) => option.targetReference)).toEqual([
      'https://en.wikipedia.org/wiki/First',
      'https://en.wikipedia.org/wiki/Second#Overview',
      'https://en.wikipedia.org/wiki/Table_article',
    ]);
    expect(result.options.map((option) => option.orderIndex)).toEqual([
      0, 1, 2,
    ]);
    expect(result.options[0]).toMatchObject({
      originalHref: '/wiki/First',
      observedLabel: 'First article',
      context: 'History',
      targetPageId: null,
      status: 'pending',
    });
    expect(result.options[1]?.observedLabel).toBe('Second');
    expect(result.revisionId).toBe('1234');
    expect(result.retrievedAt).toBe(baseInput.retrievedAt);
  });

  it('excludes references, navigation, red links, external links and the source', () => {
    const result = extractArticleLinks({
      ...baseInput,
      html: `<div class="mw-parser-output">
        <a href="/wiki/Source_article#Details">same article</a>
        <a href="https://example.org/wiki/Outside">outside</a>
        <a href="/wiki/Category:Example">category</a>
        <a class="new" href="/wiki/Not_created">red link</a>
        <sup class="reference"><a href="/wiki/Citation">citation</a></sup>
        <div class="navbox"><a href="/wiki/Navigation">nav</a></div>
        <nav><a href="/wiki/Menu">menu</a></nav>
        <a href="/wiki/Kept">kept</a>
      </div>`,
    });

    expect(result.options.map((option) => option.targetReference)).toEqual([
      'https://en.wikipedia.org/wiki/Kept',
    ]);
  });

  it('deduplicates fragments and underscore variants at the first occurrence', () => {
    const result = extractArticleLinks({
      ...baseInput,
      html: `<div class="mw-parser-output">
        <a href="/wiki/First_article#Early">first label</a>
        <a href="/wiki/First%20article#Later">later label</a>
        <a href="/wiki/first_article">case-insensitive initial</a>
      </div>`,
    });

    expect(result.options).toHaveLength(1);
    expect(result.options[0]).toMatchObject({
      originalHref: '/wiki/First_article#Early',
      observedLabel: 'first label',
    });
  });

  it('keeps a colon-containing title and does not invent a label', () => {
    const result = extractArticleLinks({
      ...baseInput,
      html: `<div class="mw-parser-output"><h2>Topics</h2><a href="/wiki/Foo%3A_Bar"></a></div>`,
    });

    expect(result.options[0]).toMatchObject({
      targetReference: 'https://en.wikipedia.org/wiki/Foo%3A_Bar',
      observedLabel: null,
      context: 'Topics',
    });
  });

  it('reports missing or empty article markup as partial with unknown count', () => {
    for (const html of ['', '<p>not article content</p>']) {
      const result = extractArticleLinks({ ...baseInput, html });
      expect(result).toMatchObject({
        options: [],
        extractionState: 'partial',
        outgoingOptionCount: null,
      });
    }
  });
});
