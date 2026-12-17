import { expect, test } from '@playwright/test';

test.describe('Patchwork E2E flow', () => {
  test('loads snapshot overview, runs impact analysis, previews export, and handles 360px viewport', async ({
    page
  }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Snapshot Overview' })).toBeVisible();
    await expect(page.getByText('partial', { exact: true })).toBeVisible();
    await expect(page.getByText('DYNAMIC_IMPORT')).toBeVisible();

    const checkoutBox = page.getByRole('checkbox', { name: /src\/checkout\.ts/ });
    await checkoutBox.check();
    await page.getByRole('button', { name: /Analyze Impact \(1\)/ }).click();

    await expect(page.getByRole('heading', { name: /Candidate Tests \(1\)/ })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Impact explorer' }).getByRole('cell', {
        name: 'tests/checkout.test.js',
        exact: true
      })
    ).toBeVisible();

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
      page.getByRole('alert').filter({ hasText: 'does not exist in snapshot' })
    ).toBeVisible();

    // Responsive 360px layout check
    await page.setViewportSize({ width: 360, height: 740 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);
  });
});
