// requirement: REQ-2.8
import { test, expect } from '@playwright/test';
import { home, region, card, men, choice, setChoice, listingNames, expectResultCount } from './helpers';

test("REQ-2.8: Filter product composition", async ({ page }) => {
  await home(page); await men(page);
  const filter = choice(region(page, 'Filters'), 'checkbox', 'Cotton');
  await setChoice(filter); await expect(filter).toBeChecked();
  await expect(card(page, 'White t-shirt')).toBeVisible();
  await expect(card(page, 'Black mug')).toHaveCount(0);
  const expected = ['Hummingbird detail t-shirt', 'White t-shirt'];
  await expectResultCount(page, expected.length);
  await expect.poll(async () => (await listingNames(page)).sort()).toEqual(expected.sort());
});
