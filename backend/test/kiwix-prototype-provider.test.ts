import { describe, expect, it, vi } from 'vitest';
import {
  KiwixPrototypeError,
  KiwixPrototypeProvider,
} from '../src/providers/kiwix-prototype-provider.js';

const bookName = 'wikipedia_en_computer_nopic_2026-12';
const reference = (title: string) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
const pageHtml = (title: string, body = '') =>
  `<html><head><title>${title}</title></head><body>
    <h1 id="firstHeading">${title}</h1>
    <div class="mw-parser-output">${body}</div>
  </body></html>`;

function provider(
  fetcher: typeof fetch,
  options: { timeoutMs?: number; maxResponseBytes?: number } = {},
) {
  return new KiwixPrototypeProvider({ bookName, fetcher, ...options });
}

describe('isolated Kiwix prototype provider', () => {
  it('follows observed local redirects and extracts ordered link evidence', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: `/content/${bookName}/Computer_science` },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          pageHtml(
            'Computer science',
            `<h2>Core topics</h2>
              <a href="Computational_science#Overview">Computational <b>science</b></a>
              <a href="/content/${bookName}/Computer_architecture">Computer architecture</a>
              <a href="/content/${bookName}/Category%3AComputer_science">category</a>
              <a href="Computational_science#Later">duplicate target</a>
              <a href="https://example.org/wiki/Outside">external</a>
              <div class="navbox"><a href="/content/${bookName}/Navigation">navigation</a></div>`,
          ),
          { headers: { 'content-type': 'text/html; charset=utf-8' } },
        ),
      );
    const result = await provider(fetcher).getArticle(
      reference('Computer Science'),
    );

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      `http://127.0.0.1:8179/content/${bookName}/Computer_Science`,
    );
    expect(result).toMatchObject({
      requestedTitle: 'Computer Science',
      canonicalTitle: 'Computer science',
      articleUrl: reference('Computer_science'),
      contentPath: 'Computer_science',
      redirectUrls: [
        `http://127.0.0.1:8179/content/${bookName}/Computer_science`,
      ],
      redirectChain: ['Computer Science', 'Computer science'],
      extractionState: 'complete',
      revisionId: null,
      httpRequests: 2,
    });
    expect(result.options.map((option) => option.observedLabel)).toEqual([
      'Computational science',
      'Computer architecture',
    ]);
    expect(result.options.map((option) => option.orderIndex)).toEqual([0, 1]);
    expect(result.options[0]).toMatchObject({
      originalHref: 'Computational_science#Overview',
      safeClickUrl: `http://127.0.0.1:8179/content/${bookName}/Computational_science#Overview`,
      targetReference: `http://127.0.0.1:8179/content/${bookName}/Computational_science#Overview`,
      context: 'Core topics',
    });
    expect(result.outgoingOptionCount).toBe(2);
    expect(result.totalMs).toBeGreaterThanOrEqual(result.retrievalMs);
    expect(result.parsingMs).toBeGreaterThanOrEqual(0);
  });

  it('accepts only validated Wikipedia input and a loopback Kiwix endpoint', async () => {
    expect(
      () =>
        new KiwixPrototypeProvider({
          bookName,
          baseUrl: 'http://192.168.1.5:8179',
        }),
    ).toThrow('HTTP loopback address');

    await expect(
      provider(vi.fn<typeof fetch>()).getArticle(
        'https://example.org/wiki/Computer',
      ),
    ).rejects.toMatchObject({ code: 'invalid_reference' });
  });

  it('rejects a redirect outside the local archive', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: 'https://example.org/article' },
      }),
    );

    await expect(
      provider(fetcher).getArticle(reference('Computer')),
    ).rejects.toMatchObject({
      code: 'invalid_data',
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('classifies articles missing from the archive without treating them as empty', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 404 }));

    await expect(
      provider(fetcher).getArticle(reference('Ada Lovelace')),
    ).rejects.toMatchObject({
      code: 'missing_article',
    });
  });

  it('enforces response size and reports unavailable extraction markup as partial', async () => {
    const oversized = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('large', {
        headers: { 'content-type': 'text/html', 'content-length': '99' },
      }),
    );
    await expect(
      provider(oversized, { maxResponseBytes: 10 }).getArticle(
        reference('Computer'),
      ),
    ).rejects.toMatchObject({ code: 'resource_limit' });

    const noArticleMarkup = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('<h1 id="firstHeading">Computer</h1>', {
        headers: { 'content-type': 'text/html' },
      }),
    );
    const partial = await provider(noArticleMarkup).getArticle(
      reference('Computer'),
    );
    expect(partial).toMatchObject({
      extractionState: 'partial',
      outgoingOptionCount: null,
      options: [],
      revisionId: null,
    });
  });

  it('distinguishes timeout from caller cancellation', async () => {
    const waitsForAbort = vi.fn<typeof fetch>(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new Error('aborted')),
            { once: true },
          );
        }),
    );
    await expect(
      provider(waitsForAbort, { timeoutMs: 10 }).getArticle(
        reference('Computer'),
      ),
    ).rejects.toBeInstanceOf(KiwixPrototypeError);
    await expect(
      provider(waitsForAbort, { timeoutMs: 10 }).getArticle(
        reference('Computer'),
      ),
    ).rejects.toMatchObject({ code: 'timeout' });

    const controller = new AbortController();
    const cancelled = provider(waitsForAbort).getArticle(
      reference('Computer'),
      controller.signal,
    );
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ code: 'cancelled' });
  });
});
