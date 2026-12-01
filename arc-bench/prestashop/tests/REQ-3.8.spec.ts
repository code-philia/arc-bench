// requirement: REQ-3.8
import { test, expect } from '@playwright/test';
import { home, action, region, openProduct, imageResource, DETAIL } from './helpers';

test('REQ-3.8: Open and close enlarged product image', async ({ page }) => {
  await home(page); await openProduct(page, DETAIL);
  const images = region(page, 'Product images');
  const main = images.getByRole('img', { name: DETAIL, exact: true });
  await expect.poll(() => imageResource(main)).toMatch(/\S+/);
  const front = await imageResource(main);
  await action(images, 'Back').click();
  await expect.poll(async () => { const source = await imageResource(main); return !!source && source !== front; }).toBe(true);
  const selected = await imageResource(main);
  await action(images, 'Zoom').click();
  const zoom = region(page, 'Product image');
  await expect(zoom).toBeVisible();
  const enlarged = zoom.getByRole('img', { name: DETAIL, exact: true });
  await expect(enlarged).toHaveCount(1); await expect(enlarged).toBeVisible();
  await action(zoom, 'Close').click(); await expect(zoom).toHaveCount(0);
  await expect(main).toHaveCount(1); await expect(main).toBeVisible();
  await expect.poll(() => imageResource(main)).toBe(selected);
  await expect(page.getByRole('heading', { name: DETAIL, exact: true })).toBeVisible();
});
