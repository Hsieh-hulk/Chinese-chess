import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { play, record, square } from './helpers.ts';

const status = (page: Page) => page.getByRole('status');

async function newPlayer(browser: Browser, isMobile: boolean): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext(isMobile ? { viewport: { width: 412, height: 839 }, hasTouch: true } : {});
  return { context, page: await context.newPage() };
}

/** Red creates a room, black opens the invitation link. */
async function startMatch(browser: Browser, isMobile: boolean) {
  const red = await newPlayer(browser, isMobile);
  const black = await newPlayer(browser, isMobile);
  await red.page.goto('/');
  await red.page.getByText('紅方', { exact: true }).click();
  await red.page.getByRole('button', { name: '建立房間' }).click();
  await expect(red.page.getByRole('heading', { name: '等待對手' })).toBeVisible();
  const link = red.page.url();
  await black.page.goto(link);
  await expect(status(red.page)).toContainText('輪到你走棋');
  await expect(status(black.page)).toContainText('等待對方走棋');
  return { red, black, link };
}

test('two browsers play each other, with black at the bottom for black', async ({ browser, isMobile }) => {
  const { red, black } = await startMatch(browser, isMobile);
  await play(red.page, '紅方炮 h2', 'e2');
  await expect(record(black.page)).toContainText('炮二平五');
  await play(black.page, '黑方馬 h9', 'g7');
  await expect(record(red.page)).toContainText('馬8進7');
  await expect(status(red.page)).toContainText('輪到你走棋');
  await expect(black.page.locator('[data-player]').last()).toHaveAttribute('data-player', 'black');
});

test('joining by typing the room code', async ({ browser, isMobile }) => {
  const red = await newPlayer(browser, isMobile);
  const black = await newPlayer(browser, isMobile);
  await red.page.goto('/');
  await red.page.getByRole('button', { name: '建立房間' }).click();
  const code = await red.page.locator('.room-code').innerText();
  await black.page.goto('/');
  await black.page.getByRole('textbox', { name: '房號' }).fill(code);
  await black.page.getByRole('button', { name: '加入房間' }).click();
  await expect(status(black.page)).toContainText('走棋');
  await expect(status(red.page)).toContainText('走棋');
});

test('closing the browser tab and returning resumes the game', async ({ browser, isMobile }) => {
  const { red, black, link } = await startMatch(browser, isMobile);
  await play(red.page, '紅方炮 h2', 'e2');
  await expect(record(black.page)).toContainText('炮二平五');

  await black.page.close();
  await expect(red.page.getByText(/斷線，等待重連 \d+ 秒/)).toBeVisible();

  const returned = await black.context.newPage();
  await returned.goto(link);
  await expect(record(returned)).toContainText('炮二平五');
  await expect(red.page.getByText(/斷線/)).toHaveCount(0);
  await play(returned, '黑方馬 h9', 'g7');
  await expect(record(red.page)).toContainText('馬8進7');
});

test('a dropped network is noticed and play continues after it returns', async ({ browser, isMobile }) => {
  test.setTimeout(60_000);
  const { red, black } = await startMatch(browser, isMobile);
  await black.context.setOffline(true);
  await expect(status(black.page)).toContainText('重新連線', { timeout: 15_000 });
  await expect(red.page.getByText(/斷線，等待重連/)).toBeVisible({ timeout: 15_000 });
  await play(red.page, '紅方炮 h2', 'e2');

  await black.context.setOffline(false);
  await expect(record(black.page)).toContainText('炮二平五', { timeout: 15_000 });
  await expect(status(black.page)).toContainText('輪到你走棋');
});

test('undo by consent, then resigning, then a rematch with sides swapped', async ({ browser, isMobile }) => {
  const { red, black } = await startMatch(browser, isMobile);
  await play(red.page, '紅方炮 h2', 'e2');
  await square(red.page, '悔棋').click();
  await expect(status(black.page)).toContainText('對方想悔棋');
  await square(black.page, '同意悔棋').click();
  await expect(status(red.page)).toContainText('輪到你走棋');
  await expect(record(red.page)).not.toContainText('炮二平五');

  await square(red.page, '認輸').click();
  await square(red.page, '確定認輸').click();
  await expect(status(black.page)).toContainText('黑方獲勝');

  await square(black.page, '再來一局').click();
  await expect(status(red.page)).toContainText('對方想再來一局');
  await square(red.page, '同意再來一局').click();
  await expect(status(black.page)).toContainText('輪到你走棋');
  await expect(red.page.locator('[data-player]').last()).toHaveAttribute('data-player', 'black');
});

test('a third visitor may watch, and a wrong code is explained', async ({ browser, isMobile, page }) => {
  const { red, black, link } = await startMatch(browser, isMobile);
  await page.goto(link);
  await expect(page.getByText(/房間已滿/)).toBeVisible();
  await page.getByRole('link', { name: '觀戰' }).click();
  await expect(status(page)).toHaveText('輪到紅方');
  await expect(red.page.getByText('1 人觀戰')).toBeVisible();
  await play(red.page, '紅方炮 h2', 'e2');
  await expect(record(page)).toContainText('炮二平五');
  await square(red.page, '說句話').click();
  await square(red.page, '請多指教').click();
  await expect(black.page.getByText('對方：請多指教')).toBeVisible();
  await expect(page.getByText('紅方：請多指教')).toBeVisible();
  await page.goto('/room/000001');
  await expect(page.getByText(/找不到這個房間/)).toBeVisible();
});

test('the phrases open where the player can see them', async ({ browser, isMobile }) => {
  const { red } = await startMatch(browser, isMobile);
  await square(red.page, '說句話').click();
  const phrases = red.page.getByRole('group', { name: '快捷用語' });
  await expect(phrases).toBeInViewport({ ratio: 1 });
});

test('a watcher on a phone reaches every control without scrolling', async ({ browser, isMobile, page }) => {
  test.skip(!isMobile, 'phones only');
  const { red, black, link } = await startMatch(browser, isMobile);
  // Enough moves to fill the record, which is what pushes the controls down.
  const moves = [
    ['紅方炮 h2', 'e2'], ['黑方馬 h9', 'g7'], ['紅方傌 h0', 'g2'], ['黑方馬 b9', 'c7'], ['紅方俥 i0', 'h0'],
    ['黑方車 a9', 'b9'], ['紅方傌 b0', 'c2'], ['黑方車 i9', 'i8'], ['紅方俥 a0', 'b0'], ['黑方卒 c6', 'c5'],
  ] as const;
  for (const [i, [piece, target]] of moves.entries()) {
    const player = i % 2 ? black : red;
    await expect(status(player.page)).toContainText('輪到你走棋');
    await play(player.page, piece, target);
  }
  await page.goto(link.replace('/room/', '/watch/'));
  await expect(record(page)).toContainText('卒3進1');

  const controls = page.locator('.actions button:visible');
  for (const control of await controls.all()) await expect(control).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await square(page, '發彈幕').click();
  // Scrolling lands on fractions of a pixel.
  await expect(page.getByRole('group', { name: '快捷用語' })).toBeInViewport({ ratio: 0.99 });
  await square(page, '加油！').click();
  await expect(page.getByRole('group', { name: '快捷用語' })).toBeHidden();
});

test('a player who strays to the lobby finds the way back', async ({ browser, isMobile }) => {
  const { black } = await startMatch(browser, isMobile);
  await black.page.goto('/');
  await black.page.getByRole('link', { name: '回到進行中的對局' }).click();
  await expect(status(black.page)).toContainText('等待對方走棋');
});

test('the lobby and rooms fit the screen without errors', async ({ browser, isMobile }) => {
  const { context, page } = await newPlayer(browser, isMobile);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.goto('/');
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: '建立房間' }).click();
  await expect(page.getByRole('heading', { name: '等待對手' })).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
  await context.close();
});
