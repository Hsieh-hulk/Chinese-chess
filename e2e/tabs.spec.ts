import { expect, test } from '@playwright/test';

test('signing out in one tab is not undone by another', async ({ browser }) => {
  const context = await browser.newContext();
  const [a, b] = [await context.newPage(), await context.newPage()];
  await a.goto('/me');
  await a.getByRole('button', { name: '使用 Google 帳號' }).click();
  await expect(a.getByText(/已綁定 Google/)).toBeVisible();
  await b.goto('/me');
  await expect(b.getByText(/已綁定 Google/)).toBeVisible();

  await a.getByRole('button', { name: '在這個裝置登出' }).click();
  await expect(a.getByRole('button', { name: '使用 Google 帳號' })).toBeVisible();
  await b.reload();
  await expect(b.getByRole('button', { name: '使用 Google 帳號' })).toBeVisible();
  await a.reload();
  await expect(a.getByRole('button', { name: '使用 Google 帳號' })).toBeVisible();
});
