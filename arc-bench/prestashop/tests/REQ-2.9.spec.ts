// requirement: REQ-2.9
import { test, expect } from '@playwright/test';
import { home, region, card, men, choice, setChoice, listingNames, expectResultCount } from './helpers';

test("REQ-2.9: Filter product brand", async ({ page }) => {
  await home(page); await men(page);
  const filter = choice(region(page, 'Filters'), 'checkbox', 'Hummingbird');
  await setChoice(filter); await expect(filter).toBeChecked();
  await expect(card(page, 'Hummingbird detail t-shirt')).toBeVisible();
  await expect(card(page, 'White t-shirt')).toHaveCount(0);
  const expected = [
    'Hummingbird detail t-shirt', 'Hummingbird cart t-shirt',
    'Hummingbird checkout-step t-shirt', 'Hummingbird order-confirmation t-shirt',
    'Hummingbird order-complete t-shirt', 'Hummingbird order-history t-shirt',
    'Hummingbird wishlist t-shirt',
  ];
  await expectResultCount(page, expected.length);
  await expect.poll(async () => (await listingNames(page)).sort()).toEqual(expected.sort());
});
