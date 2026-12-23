import { expect, test } from '@playwright/test';

test('requires both valid English Wikipedia article URLs', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('WikiPath');
  await expect(
    page.getByRole('heading', { name: 'Find a path through Wikipedia' }),
  ).toBeVisible();
  const start = page.getByRole('button', { name: 'Start search' });
  await expect(start).toBeDisabled();
  await expect(page.getByLabel('Traversal mode')).toHaveCount(0);
  await expect(page.getByText(/Guided DFS ranks observed links/)).toBeVisible();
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

test('uses dark by default and persists the explicit theme preference', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');

  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(
    page.getByRole('button', { name: 'Switch to light theme' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('wikipath-theme')))
    .toBe('light');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(
    page.getByRole('button', { name: 'Switch to dark theme' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'dark');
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
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => consoleErrors.push(error.message));
  await page.goto('/');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Destination');
  const startResponsePromise = page.waitForResponse(
    (response) =>
      response.url().includes('/api/runs') &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Start search' }).click();
  const startResponse = await startResponsePromise;
  const { job } = (await startResponse.json()) as {
    job: { jobId: string };
  };

  await expect(
    page.getByRole('heading', { name: 'DFS exploration tree' }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByText('Destination found', { exact: true }).first(),
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('.article-inspector')).toHaveCount(0);
  await expect(page.locator('.tree-list, .history')).toHaveCount(0);
  const selectedNode = page
    .locator('.article-node')
    .filter({ hasText: 'First branch' });
  await expect(
    page.getByRole('button', { name: /First branch, level 2,/ }),
  ).toBeVisible();
  const followCurrent = page.getByLabel('Follow current article');
  await expect(followCurrent).not.toBeChecked();
  await expect(selectedNode).toHaveAttribute(
    'aria-label',
    /First branch, level 2,/,
  );
  await selectedNode.click();
  await expect(selectedNode).toHaveAttribute('aria-pressed', 'true');
  const viewportBeforeInspector = await page
    .locator('.react-flow__viewport')
    .getAttribute('style');
  await expect(
    page.getByRole('dialog', { name: 'First branch' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Close article inspector' }),
  ).toBeFocused();
  await expect(
    page.getByText('Canonical title', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('First branch', { exact: true }).first(),
  ).toBeVisible();
  const fullScreenInspector = await page
    .locator('.article-inspector')
    .evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return {
        left: bounds.left,
        top: bounds.top,
        width: bounds.width,
        height: bounds.height,
      };
    });
  expect(fullScreenInspector.left).toBe(0);
  expect(fullScreenInspector.top).toBe(0);
  expect(fullScreenInspector.width).toBeGreaterThanOrEqual(390);
  await page.getByRole('button', { name: 'Close article inspector' }).click();
  await expect(selectedNode).toBeFocused();
  await expect(page.locator('.react-flow__viewport')).toHaveAttribute(
    'style',
    viewportBeforeInspector!,
  );
  await expect(followCurrent).not.toBeChecked();
  const deadEndNode = page
    .locator('.article-node')
    .filter({ hasText: 'Dead end' });
  await deadEndNode.click();
  const deadEndDialog = page.getByRole('dialog', { name: 'Dead end' });
  await expect(deadEndDialog).toBeVisible();
  await expect(deadEndDialog).toContainText(
    'No recorded hyperlinks are available for this article.',
  );
  await page.getByRole('button', { name: 'Close article inspector' }).click();
  await expect(deadEndNode).toBeFocused();
  const historyResponse = await page.request.get(
    `/api/runs/${job.jobId}/history?limit=200`,
  );
  const history = (await historyResponse.json()) as {
    items: { kind: string; nodeId?: string }[];
  };
  expect(history.items.some((event) => event.kind === 'branch_returned')).toBe(
    true,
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
    page.locator('.article-node.destination-found.exact-path-node'),
  ).toHaveCount(1);
  await expect(
    page.locator('.article-node').filter({ hasText: 'First branch' }),
  ).not.toHaveClass(/exact-path-node/);
  const stateColors = await page.evaluate(() => {
    const color = (selector: string) => {
      const node = document.querySelector(selector);
      return node ? getComputedStyle(node).backgroundColor : null;
    };
    return {
      source: color('.article-node.source-node'),
      backtracked: color('.article-node.backtracked-node'),
      destination: color('.article-node.destination-node'),
    };
  });
  expect(new Set(Object.values(stateColors)).size).toBe(3);
  const treePresentation = await page.evaluate(() => {
    const node = document.querySelector('.article-node');
    const edge = document.querySelector(
      '.react-flow__edge .react-flow__edge-path',
    );
    const root = document.documentElement;
    return {
      theme: root.dataset.theme,
      nodeRadius: node ? getComputedStyle(node).borderRadius : '',
      edgeDash: edge ? getComputedStyle(edge).strokeDasharray : '',
      edgePath: edge?.getAttribute('d') ?? '',
    };
  });
  expect(treePresentation).toMatchObject({ theme: 'dark', nodeRadius: '50%' });
  expect(treePresentation.edgeDash).not.toBe('none');
  expect(treePresentation.edgePath).toContain('C');
  await expect(page.locator('.react-flow__edge.exact-path-edge')).toHaveCount(
    2,
  );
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
  await expect(page.getByRole('button', { name: 'Zoom In' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zoom Out' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fit View' })).toBeVisible();
  await page.getByRole('button', { name: 'Zoom In' }).click();
  await page.getByRole('button', { name: 'Zoom Out' }).click();
  await page.getByRole('button', { name: 'Fit View' }).click();
  await expect(
    page.getByText(
      /Guided DFS prioritizes relevance and does not guarantee the shortest path/,
    ),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Search again' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Search again' }).click();
  await expect(page.getByLabel('Source article URL')).toHaveValue(
    'https://en.wikipedia.org/wiki/Source',
  );
  expect(consoleErrors).toEqual([]);
});

test('inspects recorded article details, relationships, links and modal behavior', async ({
  page,
}) => {
  const wikipediaRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).hostname === 'en.wikipedia.org') {
      wikipediaRequests.push(request.url());
    }
  });
  await page.goto('/');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Inspector_source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Dead_end');
  await page.getByLabel('Maximum unique articles').fill('2');
  const terminalPathRead = page.waitForResponse((response) => {
    const request = response.request();
    return (
      request.method() === 'GET' &&
      new URL(response.url()).pathname.endsWith('/path')
    );
  });
  await page.getByRole('button', { name: 'Start search' }).click();
  await expect(page.locator('.outcome strong')).toHaveText('Search exhausted', {
    timeout: 10_000,
  });
  await terminalPathRead;
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );

  const sourceNode = page
    .locator('.article-node')
    .filter({ hasText: 'Inspector source' });
  await expect(sourceNode).toBeVisible();
  const viewportBeforeOpen = await page
    .locator('.react-flow__viewport')
    .getAttribute('style');
  await sourceNode.focus();
  await expect(sourceNode).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Inspector source' });
  await expect(dialog).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Close article inspector' }),
  ).toBeFocused();
  await expect(
    dialog.getByText('https://en.wikipedia.org/wiki/Inspector_source'),
  ).toBeVisible();
  await expect(
    dialog.getByRole('link', { name: 'Open article on Wikipedia ↗' }),
  ).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Inspector_source');
  await expect(dialog.locator('.inspector-details')).toContainText('60');
  await expect(dialog.locator('.inspector-details')).toContainText(
    'Visited children',
  );
  await expect(dialog.locator('.relationship-children')).toContainText(
    'Destination',
  );
  await expect(
    dialog.getByRole('link', { name: 'Visited article link' }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('link', { name: 'Inspector link 2' }),
  ).toBeVisible();

  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(
    dialog.getByRole('link', { name: 'Inspector link 6' }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('link', { name: 'Visited article link' }),
  ).toHaveCount(0);
  for (let pageIndex = 0; pageIndex < 8; pageIndex += 1) {
    await dialog.getByRole('button', { name: 'Next' }).click();
  }
  await expect(
    dialog.getByRole('link', { name: 'Inspector link 46' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Next' }).click();
  await expect(
    dialog.getByRole('link', { name: 'Inspector link 51' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Previous' }).click();
  await expect(
    dialog.getByRole('link', { name: 'Inspector link 46' }),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Previous' }).click();
  await expect(
    dialog.getByRole('link', { name: 'Inspector link 41' }),
  ).toBeVisible();

  await dialog.getByLabel('Link status').selectOption('visited');
  await expect(
    dialog.getByRole('link', { name: 'Visited article link' }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('link', { name: 'Inspector link 2' }),
  ).toHaveCount(0);
  await dialog.getByLabel('Link status').selectOption('not-visited');
  await expect(
    dialog.getByRole('link', { name: 'Inspector link 2' }),
  ).toBeVisible();
  await dialog.getByLabel('Search observed links').fill('Needle article link');
  await expect(
    dialog.getByRole('link', { name: 'Needle article link' }),
  ).toBeVisible({ timeout: 5_000 });
  await expect(
    dialog.getByRole('link', { name: 'Inspector link 2' }),
  ).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Close article inspector' }).focus();
  await page.keyboard.press('Shift+Tab');
  expect(
    await page.evaluate(() =>
      Boolean(document.activeElement?.closest('[role="dialog"]')),
    ),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('.article-inspector')).toHaveCount(0);
  await expect(sourceNode).toBeFocused();
  await expect(page.locator('.react-flow__viewport')).toHaveAttribute(
    'style',
    viewportBeforeOpen!,
  );
  expect(wikipediaRequests).toEqual([]);

  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await sourceNode.focus();
  await page.keyboard.press('Enter');
  const lightPalette = await page
    .locator('.article-inspector')
    .evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      expected: getComputedStyle(document.documentElement)
        .getPropertyValue('--page-bg')
        .trim(),
    }));
  expect(lightPalette.background).toBe('rgb(245, 247, 250)');
  expect(lightPalette.expected).toBe('#f5f7fa');
  await page.getByRole('button', { name: 'Close article inspector' }).click();
});

test('keeps the full-screen inspector open while a fixture traversal continues', async ({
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
  const sourceNode = page
    .locator('.article-node')
    .filter({ hasText: 'SlowSource' });
  await expect(sourceNode).toBeVisible({ timeout: 10_000 });
  await sourceNode.click();
  const dialog = page.getByRole('dialog', { name: 'SlowSource' });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel search' })).toHaveCount(
    0,
  );
  await expect(page.locator('.outcome strong')).toHaveText(
    'Destination found',
    { timeout: 15_000 },
  );
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('heading', { name: 'SlowSource' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Close article inspector' }).click();
  await expect(
    page.getByRole('button', { name: 'Search again' }),
  ).toBeVisible();
  await expect(page.locator('.path-panel .path-article')).toHaveCount(3);
});

test('shows a retryable recorded-options error without leaving the inspector', async ({
  page,
}) => {
  let failOptions = true;
  await page.route('**/api/runs/*/nodes/*/options*', async (route) => {
    if (failOptions) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          message: 'Recorded options temporarily unavailable',
        }),
      });
    } else {
      await route.continue();
    }
  });
  await page.goto('/');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Destination');
  await page.getByRole('button', { name: 'Start search' }).click();
  await expect(
    page.getByText('Destination found', { exact: true }).first(),
  ).toBeVisible({ timeout: 10_000 });
  await page.locator('.article-node.source-node').click();
  const dialog = page.getByRole('dialog', { name: 'Source' });
  await expect(dialog.getByRole('alert')).toContainText(
    'Recorded options temporarily unavailable',
  );
  failOptions = false;
  await dialog.getByRole('button', { name: 'Retry' }).click();
  await expect(
    dialog.getByRole('link', { name: 'first branch' }),
  ).toBeVisible();
  await expect(dialog).toBeVisible();
});

test('Guided DFS is the sole mode and prioritizes a canonical destination', async ({
  page,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Guided_source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Destination');
  await expect(page.getByLabel('Traversal mode')).toHaveCount(0);
  await expect(
    page.getByText(/does not guarantee the shortest path/),
  ).toBeVisible();
  const startResponsePromise = page.waitForResponse(
    (response) =>
      response.url().includes('/api/runs') &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Start search' }).click();
  const startResponse = await startResponsePromise;
  const { job } = (await startResponse.json()) as {
    job: { jobId: string };
  };

  await expect(
    page.getByRole('heading', { name: 'DFS exploration tree' }),
  ).toBeVisible({ timeout: 10_000 });
  await expect(
    page.getByText('GUIDED DFS', { exact: false }).first(),
  ).toBeVisible();
  await expect(page.locator('.article-inspector')).toHaveCount(0);
  const treeResponse = await page.request.get(
    `/api/runs/${job.jobId}/tree?limit=100`,
  );
  const tree = (await treeResponse.json()) as {
    items: { nodeId: string; article: { title: string } }[];
  };
  const source = tree.items.find(
    (node) => node.article.title === 'Guided source',
  );
  expect(source).toBeDefined();
  const optionsResponse = await page.request.get(
    `/api/runs/${job.jobId}/nodes/${source!.nodeId}/options?limit=50`,
  );
  const options = (await optionsResponse.json()) as {
    items: { relevance?: { guidedOrder: number; score: number } }[];
  };
  expect(
    options.items.some(
      (option) =>
        option.relevance?.guidedOrder === 1 && option.relevance.score === 1000,
    ),
  ).toBe(true);
  await expect(page.locator('.path-panel .helper').first()).toContainText(
    'does not guarantee the shortest path',
  );
});

test('loads and highlights successful paths beyond the previous canvas limit', async ({
  page,
}) => {
  const wikipediaRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).hostname === 'en.wikipedia.org') {
      wikipediaRequests.push(request.url());
    }
  });
  await page.goto('/');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Long_path_source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Long_path_destination');
  await page.getByRole('button', { name: 'Start search' }).click();

  await expect(page.locator('.outcome strong')).toHaveText(
    'Destination found',
    {
      timeout: 10_000,
    },
  );
  await expect(page.locator('.section-heading .count')).toHaveText(
    '102 of 102 articles loaded',
  );
  await expect(page.locator('.path-panel')).toContainText('101 clicks');
  await expect(page.locator('.path-step')).toHaveCount(50);
  const nextPathPage = page.getByRole('button', {
    name: 'Load next 50 path steps',
  });
  await nextPathPage.click();
  await expect(page.locator('.path-step')).toHaveCount(100);
  await page.getByRole('button', { name: 'Load next 50 path steps' }).click();
  await expect(page.locator('.path-step')).toHaveCount(101);

  await page.getByRole('button', { name: 'Jump to destination' }).click();
  const destinationNode = page.locator(
    '.article-node.destination-found.exact-path-node',
  );
  await expect(destinationNode).toContainText('Long path destination');
  expect(wikipediaRequests).toEqual([]);
});

test('adapts theme without losing selection and stays accessible on mobile', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.removeItem('wikipath-theme'));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page
    .getByLabel('Source article URL')
    .fill('https://en.wikipedia.org/wiki/Source');
  await page
    .getByLabel('Destination article URL')
    .fill('https://en.wikipedia.org/wiki/Destination');
  await page.getByRole('button', { name: 'Start search' }).click();
  await expect(page.locator('.article-node.exact-path-node')).toHaveCount(3);

  await expect(page.locator('.tree-list, .history')).toHaveCount(0);
  await expect(page.locator('.article-inspector')).toHaveCount(0);
  const selectedArticle = page
    .locator('.article-node')
    .filter({ hasText: 'First branch' });
  await selectedArticle.click();
  await expect(selectedArticle).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('dialog', { name: 'First branch' }),
  ).toBeVisible();
  const inspectorColors = await page
    .locator('.article-inspector')
    .evaluate((element) => ({
      background: getComputedStyle(element).backgroundColor,
      text: getComputedStyle(element).color,
    }));
  expect(inspectorColors.background).toBe('rgb(15, 23, 42)');
  await page.keyboard.press('Escape');
  await expect(page.locator('.article-inspector')).toHaveCount(0);
  await expect(selectedArticle).toBeFocused();

  const darkBackground = await page
    .locator('html')
    .evaluate((element) =>
      getComputedStyle(element).getPropertyValue('--page-bg').trim(),
    );
  const metricsBeforeThemeChange = await page
    .getByRole('region', { name: 'Search statistics' })
    .innerText();
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const lightBackground = await page
    .locator('html')
    .evaluate((element) =>
      getComputedStyle(element).getPropertyValue('--page-bg').trim(),
    );
  expect(darkBackground).not.toBe(lightBackground);
  await expect(page.locator('.article-node.exact-path-node')).toHaveCount(3);
  const metricsAfterThemeChange = await page
    .getByRole('region', { name: 'Search statistics' })
    .innerText();
  expect(metricsAfterThemeChange).toBe(metricsBeforeThemeChange);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('wikipath-theme')))
    .toBe('light');
  await expect(selectedArticle).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(selectedArticle).toHaveAttribute('aria-pressed', 'true');

  for (const scheme of ['light', 'dark'] as const) {
    if (scheme === 'light') {
      await page.getByRole('button', { name: 'Switch to light theme' }).click();
    } else {
      await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    }
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await expect
      .poll(() =>
        page
          .locator('.article-node.selected')
          .evaluate((node) => getComputedStyle(node).backgroundColor),
      )
      .toBe(scheme === 'dark' ? 'rgb(63, 44, 31)' : 'rgb(255, 251, 235)');
    await expect
      .poll(() =>
        page
          .locator('.article-node.selected')
          .evaluate((node) => getComputedStyle(node).outlineColor),
      )
      .toBe(scheme === 'dark' ? 'rgb(147, 197, 253)' : 'rgb(29, 78, 216)');
    const reactFlowPalette = await page.evaluate(() => ({
      canvas: getComputedStyle(document.querySelector('.flow-wrap')!)
        .backgroundColor,
      minimap: getComputedStyle(document.querySelector('.react-flow__minimap')!)
        .backgroundColor,
      edge: getComputedStyle(document.querySelector('.react-flow__edge-path')!)
        .stroke,
      controls: getComputedStyle(
        document.querySelector('.react-flow__controls-button')!,
      ).backgroundColor,
    }));
    expect(reactFlowPalette).toEqual(
      scheme === 'dark'
        ? {
            canvas: 'rgb(17, 27, 44)',
            minimap: 'rgb(32, 43, 64)',
            edge: 'rgb(148, 163, 184)',
            controls: 'rgb(23, 32, 51)',
          }
        : {
            canvas: 'rgb(248, 250, 252)',
            minimap: 'rgb(241, 245, 249)',
            edge: 'rgb(100, 116, 139)',
            controls: 'rgb(255, 255, 255)',
          },
    );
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
      treeTop: box('.tree-panel')?.top ?? 0,
      treeWidth: box('.tree-panel')?.width ?? 0,
      canvasHeight: box('.flow-wrap')?.height ?? 0,
      path: box('.path-panel')?.top ?? 0,
      pathWidth: box('.path-panel')?.width ?? 0,
    };
  });
  expect(layout.page).toBeLessThanOrEqual(layout.viewport);
  expect(layout.treeTop).toBeLessThan(layout.path);
  expect(Math.abs(layout.treeWidth - layout.pathWidth)).toBeLessThanOrEqual(1);
  expect(layout.canvasHeight).toBeGreaterThanOrEqual(420);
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
  await expect(page.locator('.article-node.current-node')).toHaveCount(1);
  await expect(page.locator('.article-node.current-node')).toContainText(
    'Source · current',
  );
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
