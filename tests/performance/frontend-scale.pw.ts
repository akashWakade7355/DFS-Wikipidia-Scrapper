import { expect, test, type Page } from '@playwright/test';
import { layoutTree } from '../../frontend/src/tree-layout.js';

type BrowserSample = {
  firstTreeArticleMs: number;
  searchCompletionMs: number;
  loadAllRecordedPagesMs: number;
  browserHeapBytes: number | null;
  recordedArticles: number;
  mountedFlowNodes: number;
  zoomResponseMs: number;
};

function loadedArticleCount(text: string | null): number {
  const match = text?.match(/^(\d+) of \d+ articles loaded$/);
  if (!match?.[1])
    throw new Error(`Unexpected tree count: ${text ?? '(empty)'}`);
  return Number(match[1]);
}

async function browserHeap(page: Page) {
  return page.evaluate(() => {
    const browserPerformance = performance as Performance & {
      memory?: { usedJSHeapSize: number };
    };
    return browserPerformance.memory?.usedJSHeapSize ?? null;
  });
}

test('measures progressive tree rendering across deep fixture sizes', async ({
  page,
}) => {
  test.setTimeout(300_000);
  const externalRequests: string[] = [];
  await page.route('https://en.wikipedia.org/**', async (route) => {
    externalRequests.push(route.request().url());
    await route.abort();
  });
  await page.goto('/');
  const samples: Record<number, BrowserSample[]> = {};

  const sizes = process.env['WIKIPATH_PERF_SIZES']
    ?.split(',')
    .map((value) => Number(value)) ?? [100, 500, 1_000, 5_000];
  const layoutSamples = [100, 500, 1_000, 5_000].map((size) => {
    const fixture = Array.from({ length: size }, (_unused, index) => ({
      nodeId: `layout-${size}-${index}`,
      depth: index,
    }));
    const timings = Array.from({ length: 7 }, () => {
      const startedAt = performance.now();
      layoutTree(fixture);
      return performance.now() - startedAt;
    });
    timings.sort((left, right) => left - right);
    return { articles: size, medianLayoutMs: timings[3] };
  });
  const wideLayoutSamples = [100, 500, 1_000, 5_000].map((size) => {
    const fixture = [
      { nodeId: `wide-${size}-root`, depth: 0 },
      ...Array.from({ length: size - 1 }, (_unused, index) => ({
        nodeId: `wide-${size}-${index}`,
        depth: 1,
      })),
    ];
    const timings = Array.from({ length: 7 }, () => {
      const startedAt = performance.now();
      layoutTree(fixture);
      return performance.now() - startedAt;
    });
    timings.sort((left, right) => left - right);
    return { articles: size, medianLayoutMs: timings[3] };
  });
  console.info(`TREE_LAYOUT_LOCAL_PERF ${JSON.stringify(layoutSamples)}`);
  console.info(
    `WIDE_TREE_LAYOUT_LOCAL_PERF ${JSON.stringify(wideLayoutSamples)}`,
  );
  for (const size of sizes) {
    samples[size] = [];
    const repetitions = 3;
    for (let repetition = 0; repetition < repetitions; repetition += 1) {
      if (repetition > 0 || size !== 100) {
        const searchAgain = page.getByRole('button', { name: 'Search again' });
        if (await searchAgain.isVisible()) await searchAgain.click();
      }
      await page
        .getByLabel('Source article URL')
        .fill('https://en.wikipedia.org/wiki/Deep_source');
      await page
        .getByLabel('Destination article URL')
        .fill('https://en.wikipedia.org/wiki/Deep_destination');
      await page.getByLabel('Maximum unique articles').fill(String(size));
      const startedAt = Date.now();
      const runCreated = page.waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/api/runs',
      );
      await page.getByRole('button', { name: 'Start search' }).click();
      const createdResponse = await runCreated;
      const created = (await createdResponse.json()) as {
        job: { jobId: string };
      };
      await expect(page.locator('.article-node').first()).toBeVisible();
      const firstTreeArticleMs = Date.now() - startedAt;
      try {
        await expect(page.locator('.outcome strong')).toHaveText(
          'Article budget reached',
          { timeout: size >= 5_000 ? 180_000 : 60_000 },
        );
      } catch (error) {
        const summary = await page.evaluate(async (jobId) => {
          const response = await fetch(`/api/runs/${jobId}`);
          return (await response.json()) as {
            job: {
              state: string;
              terminalReason: string | null;
              metrics: { uniqueVisits: number; elapsedMs: number };
            };
          };
        }, created.job.jobId);
        console.info(`FAILED_TREE_BENCHMARK ${JSON.stringify(summary.job)}`);
        await page.evaluate(async (jobId) => {
          await fetch(`/api/runs/${jobId}/cancel`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
          });
        }, created.job.jobId);
        throw error;
      }
      const searchCompletionMs = Date.now() - startedAt;
      const count = page.locator('.section-heading .count');
      await expect(count).toHaveText(
        `${Math.min(size, 200)} of ${size} articles loaded`,
        { timeout: 30_000 },
      );

      const loadingStartedAt = Date.now();
      while (loadedArticleCount(await count.textContent()) < size) {
        const before = loadedArticleCount(await count.textContent());
        const loadMore = page.getByRole('button', {
          name: /Load next .* recorded articles/,
        });
        await expect(loadMore).toBeEnabled();
        await loadMore.click();
        await expect
          .poll(async () => loadedArticleCount(await count.textContent()), {
            timeout: 30_000,
          })
          .toBeGreaterThan(before);
      }
      if (size === 500 && repetition === 0) {
        await page.getByLabel('Find loaded article').fill('Deep article 450');
        const articleResult = page.getByRole('button', {
          name: 'Deep article 450 · depth 450',
        });
        await expect(articleResult).toBeVisible();
        await articleResult.click();
        await expect(page.locator('.article-node.selected')).toContainText(
          'Deep article 450',
        );
      }
      const loadAllRecordedPagesMs = Date.now() - loadingStartedAt;
      const mountedFlowNodes = await page
        .locator('.flow-wrap .react-flow__node')
        .count();
      const browserHeapBytes = await browserHeap(page);
      const viewport = page.locator('.react-flow__viewport');
      const beforeZoom = await viewport.getAttribute('style');
      const zoomStartedAt = Date.now();
      await page.getByRole('button', { name: 'Zoom In' }).click();
      await expect
        .poll(() => viewport.getAttribute('style'))
        .not.toBe(beforeZoom);
      const zoomResponseMs = Date.now() - zoomStartedAt;
      expect(mountedFlowNodes).toBeLessThanOrEqual(size);
      if (size >= 1_000) expect(mountedFlowNodes).toBeLessThan(size);
      samples[size].push({
        firstTreeArticleMs,
        searchCompletionMs,
        loadAllRecordedPagesMs,
        browserHeapBytes,
        recordedArticles: size,
        mountedFlowNodes,
        zoomResponseMs,
      });
    }
  }

  expect(externalRequests).toEqual([]);
  console.info(`PROGRESSIVE_TREE_PERF ${JSON.stringify(samples)}`);
});

test('measures bounded option search on a high-degree article', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const externalRequests: string[] = [];
  await page.route('https://en.wikipedia.org/**', async (route) => {
    externalRequests.push(route.request().url());
    await route.abort();
  });
  await page.goto('/');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/High_degree_source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/High_degree_target');
  await page.getByLabel('Maximum unique articles').fill('1');
  await page.getByRole('button', { name: 'Start search' }).click();
  await expect(page.locator('.outcome strong')).toHaveText(
    'Article budget reached',
    { timeout: 60_000 },
  );
  await page
    .locator('.article-node')
    .filter({ hasText: 'High degree source' })
    .click();
  const dialog = page.getByRole('dialog', { name: 'High degree source' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.inspector-details')).toContainText('2000');
  const beforeBytes = await browserHeap(page);
  const startedAt = Date.now();
  await dialog
    .getByLabel('Search observed links')
    .fill('Needle target article');
  await expect(
    dialog.getByRole('link', { name: 'High degree link 2000' }),
  ).toBeVisible({ timeout: 30_000 });
  const elapsedMs = Date.now() - startedAt;
  const afterBytes = await browserHeap(page);
  const visibleOptionRows = await dialog.locator('.option-list li').count();
  expect(visibleOptionRows).toBeLessThanOrEqual(5);
  expect(externalRequests).toEqual([]);
  console.info(
    `BOUNDED_INSPECTOR_PERF ${JSON.stringify({
      observedOptions: 2_000,
      elapsedMs,
      browserHeapBeforeBytes: beforeBytes,
      browserHeapAfterBytes: afterBytes,
      visibleOptionRows,
      optionBatchMaximum: 50,
    })}`,
  );
});
