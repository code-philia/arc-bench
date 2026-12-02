// requirement: REQ-3.3
import { test, expect } from '@playwright/test';
import { home, nav, action, region, openProduct, expectMoney, cartHeading, cartRow, success, addProduct, CART, field } from './helpers';

test("REQ-3.3: Add default product", async ({ page }) => {
  await home(page); await openProduct(page, CART); await expect(field(page, 'Quantity')).toHaveValue('1');
  await action(page, 'Add to cart').click(); await expect(success(page)).toBeVisible(); await expect(success(page)).toContainText(CART);
  await expect(action(nav(page), 'Cart')).toContainText(/(?<![\d.,+\-−])1(?![\d.,])/, { useInnerText: true });
});

test("REQ-3.3: Continue on same product", async ({ page }) => {
  await home(page); await addProduct(page, CART);
  await action(success(page), 'Continue shopping').click(); await expect(success(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: CART, exact: true })).toBeVisible(); await expect(action(page, 'Add to cart')).toBeVisible();
});

test("REQ-3.3: Proceed from confirmation to cart", async ({ page }) => {
  await home(page); await addProduct(page, CART); await action(success(page), 'Proceed to checkout').click();
  await expect(cartHeading(page)).toBeVisible();
  await expect(cartRow(page, CART)).toBeVisible(); await expectMoney(region(cartRow(page, CART), 'Subtotal'), 25);
});
