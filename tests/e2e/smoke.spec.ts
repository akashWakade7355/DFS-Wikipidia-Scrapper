import { expect, test } from '@playwright/test';

test('requires both valid English Wikipedia article URLs', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('WikiPath');
  await expect(
    page.getByRole('heading', { name: 'Find a path through Wikipedia' }),
  ).toBeVisible();
  const start = page.getByRole('button', { name: 'Start search' });
  await expect(start).toBeDisabled();
  await expect(page.getByLabel('Traversal mode')).toHaveValue('strict');
  const providerConfiguration = await page.request
    .get('/api/health')
    .then((response) => response.json());
  expect(providerConfiguration.liveEnabled).toBe(true);
  expect(providerConfiguration.kiwixEnabled).toBe(false);
  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByText('Fixture demo', { exact: true })).toHaveCount(0);
  await expect(
    page.getByText(/at most 100 API requests per run/),
  ).toBeVisible();
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://example.org/wiki/Destination');
  await expect(start).toBeDisabled();
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Destination');
  await expect(start).toBeEnabled();
  await page.getByLabel('Maximum unique articles').fill('0');
  await expect(start).toBeDisabled();
});

test('does not offer a fixture fallback when Live Wikipedia is unavailable', async ({
  page,
}) => {
  await page.route('**/api/health', (route) =>
    route.fulfill({
      json: {
        status: 'ok',
        liveEnabled: false,
        liveOperationalLimits: {
          maxRequests: 100,
          requestTimeoutMs: 15_000,
          minRequestIntervalMs: 1_000,
          maxRunDurationMs: 180_000,
          maxResponseBytes: 5_000_000,
        },
      },
    }),
  );
  await page.goto('/');

  await expect(page.getByRole('radio')).toHaveCount(0);
  await expect(page.getByText('Fixture demo', { exact: true })).toHaveCount(0);
  await expect(
    page.getByText(/Local Kiwix and Live Wikipedia are unavailable/),
  ).toBeVisible();
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Destination');
  await expect(
    page.getByRole('button', { name: 'Start search' }),
  ).toBeDisabled();
});

test('runs a fixture-backed search and shows progress, tree and exact path', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Destination');
  await page.getByRole('button', { name: 'Start search' }).click();

  await expect(
    page.getByRole('heading', { name: 'DFS exploration tree' }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByText('Destination found', { exact: true }).first(),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.history ol')).toContainText(
    'Visited Source at depth 0',
  );
  await expect(page.locator('.history ol')).toContainText(
    'DFS return: Dead end',
  );
  await expect(page.locator('.history ol')).toContainText(
    'DFS return: First branch',
  );
  await expect(
    page.getByRole('heading', { name: 'Exact navigation path' }),
  ).toBeVisible();
  await expect(
    page.locator('.path-panel .path-article strong').first(),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: '“second branch” ↗' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: '“destination link” ↗' }),
  ).toBeVisible();
  await expect(page.locator('.path-panel')).toContainText(
    'Article source: Automated test fixture',
  );
  await expect(page.locator('.path-panel')).toContainText(
    'Link evidence: Automated test fixture',
  );
  await expect(page.locator('.article-node.exact-path-node')).toHaveCount(3);
  await expect(page.locator('.react-flow__edge.exact-path-edge')).toHaveCount(
    2,
  );
  await expect(
    page.getByRole('heading', { name: 'Observed options (2)' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'first branch' })).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'second branch', exact: true }),
  ).toBeVisible();
  const visibleDesktopGraph = await page.evaluate(() => {
    const canvas = document
      .querySelector('.flow-wrap')
      ?.getBoundingClientRect();
    const nodes = [
      ...document.querySelectorAll('.flow-wrap .react-flow__node'),
    ].map((node) => node.getBoundingClientRect());
    return Boolean(
      canvas &&
      nodes.length > 0 &&
      nodes.every(
        (node) =>
          node.left >= canvas.left &&
          node.right <= canvas.right &&
          node.top >= canvas.top &&
          node.bottom <= canvas.bottom,
      ),
    );
  });
  expect(visibleDesktopGraph).toBe(true);
  await expect(page.locator('.react-flow__minimap')).toBeVisible();
  await expect(
    page.getByText(
      'Strict DFS follows original link order and does not guarantee the shortest path.',
      {
        exact: false,
      },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Search again' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Search again' }).click();
  await expect(page.getByLabel('Source article URL')).toHaveValue(
    'https://en.wikipedia.org/wiki/Source',
  );
});

test('guided mode prioritizes a canonical destination and explains its ranking', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Guided_source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Destination');
  await page.getByLabel('Traversal mode').selectOption('guided');
  await expect(
    page.getByText(/does not guarantee the shortest path/),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Start search' }).click();

  await expect(
    page.getByRole('heading', { name: 'DFS exploration tree' }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByText('GUIDED DFS', { exact: false }).first(),
  ).toBeVisible();
  await expect(page.locator('.history ol')).toContainText(
    'Visited Destination at depth 1',
  );
  await expect(page.locator('.option-list')).toContainText(
    'Guided priority #1 · score 1000/1000 · canonical destination ID',
  );
  await expect(page.locator('.path-panel .helper').first()).toContainText(
    'does not guarantee the shortest path',
  );
});

test('adapts theme without losing selection and stays accessible on mobile', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Destination');
  await page.getByRole('button', { name: 'Start search' }).click();
  await expect(page.locator('.article-node.exact-path-node')).toHaveCount(3);

  const listSummary = page.locator('.tree-list summary');
  await listSummary.click();
  const selectedArticle = page.locator('.tree-list button').nth(1);
  await selectedArticle.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'First branch' }),
  ).toBeVisible();

  await page.emulateMedia({ colorScheme: 'light' });
  const lightBackground = await page
    .locator('html')
    .evaluate((element) =>
      getComputedStyle(element).getPropertyValue('--page-bg').trim(),
    );
  await page.emulateMedia({ colorScheme: 'dark' });
  const darkBackground = await page
    .locator('html')
    .evaluate((element) =>
      getComputedStyle(element).getPropertyValue('--page-bg').trim(),
    );
  expect(darkBackground).not.toBe(lightBackground);
  await expect(
    page.getByRole('heading', { name: 'First branch' }),
  ).toBeVisible();

  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await expect
      .poll(() =>
        page
          .locator('.article-node.selected')
          .evaluate((node) => getComputedStyle(node).backgroundColor),
      )
      .toBe(scheme === 'dark' ? 'rgb(32, 60, 100)' : 'rgb(239, 246, 255)');
    const contrast = await page.locator('html').evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      const parse = (value: string) => {
        const normalized = value.trim();
        const hex = normalized.startsWith('#') ? normalized.slice(1) : null;
        const channels = hex
          ? hex.length === 3
            ? [...hex].map((channel) => Number.parseInt(channel + channel, 16))
            : (hex
                .match(/.{2}/g)
                ?.map((channel) => Number.parseInt(channel, 16)) ?? [])
          : (normalized
              .match(/[\d.]+/g)
              ?.slice(0, 3)
              .map(Number) ?? []);
        return channels.slice(0, 3).map((channel) => {
          const normalized = channel / 255;
          return normalized <= 0.04045
            ? normalized / 12.92
            : ((normalized + 0.055) / 1.055) ** 2.4;
        });
      };
      const ratio = (foreground: string, background: string) => {
        const [f, b] = [parse(foreground), parse(background)].map((channels) =>
          channels.reduce(
            (sum, channel, index) =>
              sum + channel * [0.2126, 0.7152, 0.0722][index]!,
            0,
          ),
        );
        return (Math.max(f!, b!) + 0.05) / (Math.min(f!, b!) + 0.05);
      };
      const nodePairs = [...document.querySelectorAll('.article-node')].flatMap(
        (node) => {
          const background = getComputedStyle(node).backgroundColor;
          return [...node.querySelectorAll('strong, span, small')].map((text) =>
            ratio(getComputedStyle(text).color, background),
          );
        },
      );
      const nodeBackgrounds = [
        ...document.querySelectorAll('.article-node'),
      ].map((node) => getComputedStyle(node).backgroundColor);
      return {
        ratios: [
          ratio(
            style.getPropertyValue('--primary-text'),
            style.getPropertyValue('--surface-bg'),
          ),
          ratio(
            style.getPropertyValue('--secondary-text'),
            style.getPropertyValue('--surface-bg'),
          ),
          ratio(
            style.getPropertyValue('--found-text'),
            style.getPropertyValue('--found-bg'),
          ),
          ratio(
            style.getPropertyValue('--returned-text'),
            style.getPropertyValue('--returned-bg'),
          ),
          ratio(
            style.getPropertyValue('--failed-text'),
            style.getPropertyValue('--failed-bg'),
          ),
          ratio(
            style.getPropertyValue('--focus'),
            style.getPropertyValue('--page-bg'),
          ),
          ...nodePairs,
        ],
        nodeBackgrounds,
      };
    });
    expect(contrast.ratios.every((ratio) => ratio >= 4.5)).toBe(true);
    if (scheme === 'dark') {
      expect(
        contrast.nodeBackgrounds.every(
          (background) => background !== 'rgb(255, 255, 255)',
        ),
      ).toBe(true);
    }
  }

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const motion = await page.locator('html').evaluate((element) => ({
    reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
    duration: getComputedStyle(element)
      .getPropertyValue('--motion-return')
      .trim(),
  }));
  expect(motion).toEqual({ reduce: true, duration: '0ms' });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.react-flow__minimap')).toBeHidden();
  await page.getByRole('button', { name: 'Fit visible' }).click();
  await page
    .waitForFunction(
      () => {
        const canvas = document
          .querySelector('.flow-wrap')
          ?.getBoundingClientRect();
        const nodes = [
          ...document.querySelectorAll('.flow-wrap .react-flow__node'),
        ].map((node) => node.getBoundingClientRect());
        return Boolean(
          canvas &&
          nodes.length > 0 &&
          nodes.every(
            (node) =>
              node.left >= canvas.left &&
              node.right <= canvas.right &&
              node.top >= canvas.top &&
              node.bottom <= canvas.bottom,
          ),
        );
      },
      undefined,
      { timeout: 5_000 },
    )
    .catch(() => undefined);
  const mobileFit = await page.evaluate(() => {
    const box = (rect: DOMRect) => ({
      left: Math.round(rect.left),
      right: Math.round(rect.right),
      top: Math.round(rect.top),
      bottom: Math.round(rect.bottom),
    });
    const canvas = document
      .querySelector('.flow-wrap')
      ?.getBoundingClientRect();
    const nodes = [
      ...document.querySelectorAll('.flow-wrap .react-flow__node'),
    ].map((node) => box(node.getBoundingClientRect()));
    return { canvas: canvas ? box(canvas) : null, nodes };
  });
  expect(
    Boolean(
      mobileFit.canvas &&
      mobileFit.nodes.length > 0 &&
      mobileFit.nodes.every(
        (node) =>
          node.left >= mobileFit.canvas!.left &&
          node.right <= mobileFit.canvas!.right &&
          node.top >= mobileFit.canvas!.top &&
          node.bottom <= mobileFit.canvas!.bottom,
      ),
    ),
    JSON.stringify(mobileFit),
  ).toBe(true);
  const layout = await page.evaluate(() => {
    const box = (selector: string) =>
      document.querySelector(selector)?.getBoundingClientRect();
    return {
      viewport: window.innerWidth,
      page: document.documentElement.scrollWidth,
      tree: box('.tree-panel')?.top ?? 0,
      inspector: box('.inspector')?.top ?? 0,
      path: box('.path-panel')?.top ?? 0,
    };
  });
  expect(layout.page).toBeLessThanOrEqual(layout.viewport);
  expect(layout.tree).toBeLessThan(layout.inspector);
  expect(layout.inspector).toBeLessThan(layout.path);
});

test('shows zero-click and budget-limited outcomes truthfully', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Source');
  await page.getByRole('button', { name: 'Start search' }).click();
  await expect(page.getByText('0 clicks', { exact: false })).toBeVisible({
    timeout: 10_000,
  });

  await page.getByRole('button', { name: 'Search again' }).click();
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Destination');
  await page.getByLabel('Maximum unique articles').fill('1');
  await page.getByRole('button', { name: 'Start search' }).click();
  await expect(page.locator('.outcome strong')).toHaveText(
    'Article budget reached',
    { timeout: 10_000 },
  );
  await expect(
    page.getByText(/Destination not found within 1 article visits/),
  ).toBeVisible();
});

test('cancels an active backend traversal and keeps its partial tree', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/SlowSource');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Destination');
  await page.getByRole('button', { name: 'Start search' }).click();
  const cancelButton = page.getByRole('button', { name: 'Cancel search' });
  await expect(cancelButton).toBeEnabled({ timeout: 10_000 });
  await expect(page.locator('.article-node')).toHaveCount(1, {
    timeout: 5_000,
  });
  await cancelButton.click();

  await expect(page.locator('.outcome strong')).toHaveText('Search cancelled', {
    timeout: 10_000,
  });
  await expect(
    page.getByText('Search cancelled by the user', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('.article-node')).toHaveCount(1);
  await expect(page.locator('.path-panel .path-article')).toHaveCount(0);

  await page.getByRole('button', { name: 'Search again' }).click();
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Source');
  await page.getByRole('button', { name: 'Start search' }).click();
  await expect(
    page.getByText('Destination found', { exact: true }).first(),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.article-node.exact-path-node')).toHaveCount(3);
});
