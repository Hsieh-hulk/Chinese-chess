import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { record, square } from './helpers.ts';

/** Long enough to be rated. */
const MOVES = ['h2e2', 'h9g7', 'h0g2', 'b9c7', 'i0h0', 'a9b9', 'b0c2', 'i9i8', 'a0b0', 'c6c5'];

const status = (page: Page) => page.getByRole('status');

// Everyone queueing on the test server could be paired, so only one project does.
test.skip(({ isMobile }) => isMobile, 'uses the shared queue');

test('two players are matched, rated, and can review the game', async ({ browser }) => {
  const pages = [await (await browser.newContext()).newPage(), await (await browser.newContext()).newPage()];
  for (const page of pages) {
    await page.goto('/');
    await page.getByRole('link', { name: '開始配對' }).click();
  }
  for (const page of pages) await expect(status(page)).toContainText('走棋');
  const isFirstRed = (await status(pages[0]!).innerText()).includes('輪到你');
  const [red, black] = isFirstRed ? [pages[0]!, pages[1]!] : [pages[1]!, pages[0]!];

  for (const [i, move] of MOVES.entries()) {
    const page = i % 2 === 0 ? red : black;
    await page.getByRole('button', { name: new RegExp(`^.方. ${move.slice(0, 2)}$`) }).click();
    await page.getByRole('button', { name: `走到 ${move.slice(2)}` }).click();
  }
  await expect(record(red)).toContainText('卒3進1');
  await square(black, '認輸').click();
  await square(black, '確定認輸').click();
  await expect(status(red)).toContainText('紅方獲勝，認輸，積分 +20');
  await expect(status(black)).toContainText('積分 −20');

  await red.getByRole('link', { name: '復盤' }).click();
  await expect(status(red)).toContainText('第 10 步，共 10 步');
  await square(red, '上一步').click();
  await expect(status(red)).toContainText('第 9 步');
  const downloading = red.waitForEvent('download');
  await square(red, '下載 PGN').click();
  expect(await readFile(await (await downloading).path(), 'utf8')).toContain('1. H2-E2');

  await red.goto('/me');
  await expect(red.getByText('1220')).toBeVisible();
  await expect(red.getByText('勝負和只計算排位賽。')).toBeVisible();
  await expect(red.getByRole('list', { name: '對局紀錄' })).toContainText('積分 +20');
});

test('cancelling leaves the queue', async ({ browser }) => {
  const [a, b] = [await (await browser.newContext()).newPage(), await (await browser.newContext()).newPage()];
  await a!.goto('/ranked');
  await expect(a!.getByText(/你的積分 1200/)).toBeVisible();
  await a!.getByRole('link', { name: '取消配對' }).click();
  await b!.goto('/ranked');
  await b!.waitForTimeout(2_000);
  await expect(b!.getByRole('heading', { name: '尋找對手中' })).toBeVisible();
});

test('a Google account brings the player to another browser', async ({ browser }) => {
  const names: string[] = [];
  for (let i = 0; i < 2; i++) {
    const page = await (await browser.newContext()).newPage();
    await page.goto('/me');
    await page.getByRole('button', { name: '使用 Google 帳號' }).click();
    await expect(page.getByText(/已綁定 Google/)).toBeVisible();
    names.push(await page.getByRole('heading', { level: 1 }).innerText());
    if (i === 1) {
      await page.getByRole('button', { name: '在這個裝置登出' }).click();
      await expect(page.getByRole('button', { name: '使用 Google 帳號' })).toBeVisible();
    }
  }
  expect(names[0]).toMatch(/^棋友 \d{4}$/);
  expect(names[1]).toBe(names[0]);
});
