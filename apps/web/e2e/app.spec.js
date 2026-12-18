import { expect, test } from '@playwright/test';

test.describe('CodeScope Multi-Page E2E', () => {
  test('navigates Workspace -> Overview -> Impact Analysis -> Graph Explorer -> Diagnostics -> History without console errors', async ({
    page
  }) => {
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    // 1. Workspace Home
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Trace the change/ })
    ).toBeVisible();
    await expect(page.getByRole('region', { name: 'Quick impact check' })).toContainText(
      'src/math.js'
    );
    await page.getByRole('region', { name: 'Quick impact check' }).getByRole('button', { name: 'Analyze impact' }).click();
    await expect(page.getByRole('region', { name: 'Quick impact check' })).toContainText('tests/checkout.test.js');
    await expect(page.getByRole('region', { name: 'Recent repositories' })).toContainText('sample-repo');

    // 2. Open Repository / Snapshot Overview
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Snapshot Overview/ })).toBeVisible();
    await expect(page.getByText('Partial analysis:')).toBeVisible();

    // 3. Impact Analysis Workflow
    await page.getByRole('button', { name: 'Open Impact Analysis' }).click();
    await expect(page.getByRole('heading', { name: 'Impact Analysis' })).toBeVisible();

    await page.getByRole('checkbox', { name: /src\/math\.js/ }).check();
    await page.getByRole('button', { name: /Analyze impact \(1\)/ }).click();
    await expect(page.getByRole('region', { name: 'Recommendation evidence' })).toContainText(
      'src/math.js -> src/pricing.js -> src/checkout.ts -> tests/checkout.test.js'
    );

    // Export preview
    await page.getByRole('button', { name: 'Preview Export' }).click();
    await expect(page.getByLabel('Export preview')).toContainText('Advisory Note:');

    // 4. Dedicated 3-pane Graph Explorer (via Open in Graph Explorer)
    await page.getByRole('button', { name: 'Open in Graph Explorer' }).first().click();
    const graphSection = page.getByRole('region', { name: 'Interactive dependency graph explorer' });
    await expect(graphSection.getByRole('img', { name: 'Cytoscape dependency and test impact graph' })).toBeVisible();

    // Open file browser & check node count
    await graphSection.getByRole('button', { name: 'Toggle file browser' }).click();
    await expect(graphSection.getByText(/8\/8 nodes/)).toBeVisible();

    // Search & select node
    await graphSection.getByLabel('Search graph files').fill('pricing.js');
    await graphSection
      .getByLabel('Graph file browser')
      .getByRole('button', { name: /src\/pricing\.js/ })
      .click();
    await expect(graphSection.getByRole('region', { name: 'Selected node details' })).toContainText('src/pricing.js');

    // Filter test files off & on
    await graphSection.locator('summary', { hasText: 'Filters' }).click();
    const testFilter = graphSection.getByRole('checkbox', { name: 'Test files' });
    await testFilter.uncheck();
    await expect(graphSection.getByText(/6\/8 nodes/)).toBeVisible();
    await testFilter.check();

    // Propagation layers stepper
    const propControls = graphSection.getByLabel('Impact propagation controls');
    await expect(propControls).toBeVisible();
    await propControls.getByRole('button', { name: 'Start at layer 0' }).click();
    await expect(propControls).toContainText('Layer 0');
    await propControls.getByRole('button', { name: 'Show all' }).click();
    await expect(propControls).toContainText('All layers');

    // Reset graph
    await graphSection.locator('summary', { hasText: 'More' }).click();
    await graphSection.getByRole('button', { name: 'Reset graph' }).click();

    // Guided Lessons flow
    await graphSection.getByRole('button', { name: 'Lessons' }).click();
    await graphSection.locator('summary', { hasText: 'More' }).click();
    const lessonsPanel = graphSection.getByRole('region', { name: 'Guided dependency lessons' });
    await expect(lessonsPanel).toBeVisible();
    await lessonsPanel.getByRole('button', { name: /Reverse Traversal/ }).click();
    await lessonsPanel.getByRole('button', { name: 'Next step' }).click();
    await lessonsPanel.getByRole('button', { name: 'Exit Lesson' }).click();
    await expect(lessonsPanel).not.toBeVisible();

    // 5. Diagnostics page
    await page.getByRole('button', { name: /Diagnostics/ }).click();
    await expect(page.getByRole('heading', { name: 'Analysis Diagnostics' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Diagnostics list' })).toContainText('DYNAMIC_IMPORT');

    // 6. History page
    await page.getByRole('button', { name: /History/ }).click();
    await expect(page.getByRole('heading', { name: /Snapshot History/ })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Snapshot history table' })).toContainText('partial');

    // 7. Responsive viewport checks across 320, 390, 768, 1024, and 1440 pixels
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);
    }
    expect(consoleErrors).toEqual([]);
  });

  test('displays clear error alert for out-of-snapshot changed path', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await page.getByRole('button', { name: 'Open Impact Analysis' }).click();
    await page.getByLabel('Manual changed file path').fill('src/does-not-exist.js');
    await page.getByRole('button', { name: 'Add Path' }).click();
    await page.getByRole('button', { name: /Analyze impact/ }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'does not exist in snapshot' })).toBeVisible();
  });

  test('renders NotFoundPage for unknown routes and keeps summary usable if graph fails', async ({ page }) => {
    await page.goto('/non-existent-route');
    await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to Workspace' }).click();
    await expect(
      page.getByRole('heading', { name: /Trace the change/ })
    ).toBeVisible();

    await page.route('**/api/v1/snapshots/*/graph*', (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Graph service unavailable' } }) })
    );
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Snapshot Overview/ })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Graph summary unavailable' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  });

  test('opens pixelated How It Works modal and imports a public GitHub URL', async ({ page }) => {
    await page.goto('/');

    // Pixelated How It Works modal
    await page.getByRole('button', { name: 'How this works' }).click();
    const dialog = page.getByRole('dialog', { name: 'How CodeScope works' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('STEP 01 // INGEST');
    await dialog.getByRole('button', { name: /Next Step/ }).click();
    await expect(dialog).toContainText('STEP 02 // AST PARSE');
    await dialog.getByRole('button', { name: 'Close modal' }).click();
    await expect(dialog).not.toBeVisible();

    // Public GitHub URL import flow
    await page.route('**/api/v1/repositories/import-github', (route) =>
      route.fulfill({
        status: 202,
        contentType: 'application/json',
        body: JSON.stringify({
          repository: { id: '33333333-3333-4333-8333-333333333333', name: 'AnushKamble/CodeScope' },
          duplicate: false,
          snapshot: {
            id: '44444444-4444-4444-8444-444444444444',
            repositoryId: '33333333-3333-4333-8333-333333333333',
            contentHash: 'deadbeef'.repeat(8),
            state: 'completed',
            fileCount: 12
          },
          indexJob: { id: '55555555-5555-4555-8555-555555555555', state: 'completed' }
        })
      })
    );

    await page.getByRole('button', { name: 'Import repository' }).click();
    await expect(page.getByRole('heading', { name: 'Import Repository' })).toBeVisible();
    await page.getByLabel('GitHub repository URL').fill('https://github.com/AnushKamble/CodeScope');
    await page.getByRole('button', { name: 'Import from GitHub' }).click();
    await expect(page.getByRole('region', { name: 'GitHub import result' })).toContainText(
      'AnushKamble/CodeScope'
    );
  });
});
