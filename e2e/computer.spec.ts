import { expect, test } from '@playwright/test';
import { play, record } from './helpers.ts';

test('the computer answers at full strength', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto('/computer');
  await page.getByText('困難', { exact: true }).click();
  await page.getByRole('button', { name: '開始對弈' }).click();
  await play(page, '紅方炮 h2', 'e2');
  await expect(page.getByRole('status')).toContainText('電腦思考中');
  await expect(page.getByRole('status')).toContainText('輪到你走棋', { timeout: 10_000 });
  await expect(record(page).getByRole('listitem')).toHaveText(/^1炮二平五.{4}$/);
  expect(errors).toEqual([]);
});
