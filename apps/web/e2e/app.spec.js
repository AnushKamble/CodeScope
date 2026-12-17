import { expect, test } from '@playwright/test';

test.describe('Patchwork E2E flow', () => {
  test('loads snapshot overview, explores interactive graph, runs impact analysis, inspects explanation paths, previews export, and handles 360px viewport', async ({
    page
  }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Snapshot Overview' })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Snapshot overview' }).getByText('partial', { exact: true })
    ).toBeVisible();
    await expect(page.getByText('DYNAMIC_IMPORT')).toBeVisible();

    // Interactive Graph Explorer checks
    const graphSection = page.getByRole('region', { name: 'Interactive dependency graph explorer' });
    await expect(graphSection.getByText('Showing 8 of 8 nodes and 6 of 6 edges')).toBeVisible();
    await expect(graphSection.getByRole('img', { name: 'Cytoscape dependency and test impact graph' })).toBeVisible();

    // Search and select node
    await graphSection.getByLabel('Search graph files').fill('pricing.js');
    await graphSection.getByRole('region', { name: 'Graph search results' }).getByRole('button', { name: 'src/pricing.js' }).click();
    await expect(graphSection.getByRole('region', { name: 'Selected node details' })).toContainText('src/pricing.js');

    // Filter test files off and back on
    const testFilter = graphSection.getByRole('checkbox', { name: 'Test files' });
    await testFilter.uncheck();
    await expect(graphSection.getByText('Showing 6 of 8 nodes')).toBeVisible();
    await testFilter.check();
    await expect(graphSection.getByText('Showing 8 of 8 nodes')).toBeVisible();

    // Select modified file & analyze impact
    const mathBox = page.getByRole('checkbox', { name: /src\/math\.js/ });
    await mathBox.check();
    await page.getByRole('button', { name: /Analyze Impact \(1\)/ }).click();

    await expect(page.getByRole('heading', { name: /Candidate Tests \(2\)/ })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Impact explorer' }).getByRole('cell', {
        name: 'tests/checkout.test.js',
        exact: true
      })
    ).toBeVisible();

    // Select recommended test in graph explanation panel & verify real path
    const explainPanel = graphSection.getByRole('region', { name: 'Impact explanation panel' });
    await explainPanel.getByRole('button', { name: 'tests/checkout.test.js' }).click();
    await expect(explainPanel).toContainText('src/math.js -> src/pricing.js -> src/checkout.ts -> tests/checkout.test.js');

    // Reset graph
    await graphSection.getByRole('button', { name: 'Reset graph' }).click();
    await expect(graphSection.getByRole('region', { name: 'Selected node details' })).toContainText('Select a node');

    // Export preview
    await page.getByRole('button', { name: 'Preview Export' }).click();
    const preview = page.getByLabel('Export preview');
    await expect(preview).toContainText('tests/checkout.test.js');
    await expect(preview).toContainText('Advisory Note:');

    if (process.env.CAPTURE_SCREENSHOT === '1') {
      await page.screenshot({ path: '../../assets/demo-overview.png', fullPage: true });
    }

    // Error state: out-of-snapshot path
    await page.getByLabel('Changed file path').fill('src/does-not-exist.js');
    await page.getByRole('button', { name: 'Add Path' }).click();
    await page.getByRole('button', { name: /Analyze Impact/ }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'does not exist in snapshot' }).first()
    ).toBeVisible();

    // Responsive 360px layout check
    await page.setViewportSize({ width: 360, height: 740 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);
  });
});
