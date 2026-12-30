import { expect, test, type Browser, type Page } from '@playwright/test';
import { record, square } from './helpers.ts';

const status = (page: Page) => page.getByRole('status');
const facedown = (page: Page) => page.getByRole('button', { name: /^蓋住的棋子/ });
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Plays one turn if it is this page's turn: a capture where possible, then a flip, then any move. */
const playTurn = (page: Page): Promise<boolean> => page.evaluate(async () => {
  const find = (pattern: RegExp) =>
    [...document.querySelectorAll('.board .is-actionable')].filter((hit) => pattern.test(hit.getAttribute('aria-label') ?? ''));
  const any = (hits: Element[]) => hits[Math.floor(Math.random() * hits.length)];
  const click = async (hit: Element) => {
    hit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  };
  const steps: string[] = [];
  for (const own of find(/^[紅黑]方/)) {
    const name = own.getAttribute('aria-label')!;
    await click(own);
    const capture = find(/^走到 .*吃/)[0];
    if (capture) return click(capture).then(() => true);
    if (find(/^走到/).length > 0) steps.push(name);
    await click(own);
  }
  const hidden = any(find(/^蓋住的棋子/));
  if (hidden) return click(hidden).then(() => true);
  const mover = find(/^[紅黑]方/).find((hit) => hit.getAttribute('aria-label') === steps[Math.floor(Math.random() * steps.length)]);
  if (!mover) return false;
  await click(mover);
  const target = any(find(/^走到/));
  if (target) await click(target);
  return true;
});

async function startOnline(browser: Browser, isMobile: boolean) {
  const options = isMobile ? { viewport: { width: 375, height: 740 }, hasTouch: true } : {};
  const open = async () => (await browser.newContext(options)).newPage();
  const [first, second, visitor] = [await open(), await open(), await open()];
  await first.goto('/');
  await first.getByText('暗棋', { exact: true }).last().click();
  await first.getByText('先手', { exact: true }).click();
  await first.getByRole('button', { name: '建立房間' }).click();
  await expect(first.getByText(/暗棋，你先手/)).toBeVisible();
  const link = first.url();
  await second.goto(link);
  await expect(status(first)).toContainText('輪到你走棋');
  return { first, second, visitor, link };
}

test('a whole game on one device, starting from the lobby', async ({ page, isMobile }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByRole('link', { name: '同一台裝置玩暗棋' }).click();
  if (isMobile) {
    const prompt = page.getByRole('heading', { name: '請將裝置轉為橫向' });
    await expect(prompt).toBeVisible();
    for (const viewport of [{ width: 844, height: 390 }, { width: 667, height: 375 }]) {
      await page.setViewportSize(viewport);
      await expect(prompt).toBeHidden();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
      expect(scrollHeight).toBeLessThanOrEqual(viewport.height);
      const boardBox = (await page.getByRole('group', { name: '棋盤' }).boundingBox())!;
      const leftTrayBox = (await page.locator('.captured-slot-left').boundingBox())!;
      const rightTrayBox = (await page.locator('.captured-slot-right').boundingBox())!;
      expect(leftTrayBox.x + leftTrayBox.width).toBeLessThanOrEqual(boardBox.x + 2);
      expect(rightTrayBox.x).toBeGreaterThanOrEqual(boardBox.x + boardBox.width - 2);
      const squareSize = ((66 / 552) * boardBox.width);
      expect(squareSize).toBeGreaterThanOrEqual(52);
      await expect(page.getByRole('group', { name: '棋盤' })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: '求和' })).toBeVisible();
      for (const control of await page.locator('.actions button:visible, .actions a:visible').all()) {
        await expect(control).toBeInViewport({ ratio: 1 });
        expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    }
    await page.setViewportSize({ width: 844, height: 390 });
  }
  await expect(facedown(page)).toHaveCount(32);
  await expect(page.locator('.square-names')).toHaveCount(0);
  await expect(page.getByRole('list', { name: '棋譜' })).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: '紅方吃子' })).toBeVisible();
  await expect(page.getByRole('complementary', { name: '黑方吃子' })).toBeVisible();
  const timer = page.getByRole('timer', { name: '剩餘秒數' });
  const initialSeconds = Number(await timer.textContent());
  expect(initialSeconds).toBeGreaterThanOrEqual(15);
  expect(initialSeconds).toBeLessThanOrEqual(20);
  await page.waitForTimeout(1200);
  expect(Number(await timer.textContent())).toBeLessThan(initialSeconds);
  await square(page, '蓋住的棋子 d1').dispatchEvent('pointerdown', { button: 0, isPrimary: true, pointerType: 'touch' });
  await expect(square(page, '蓋住的棋子 d1')).toHaveCount(0);
  await expect(status(page)).toContainText('還有 31 枚沒翻開');
  const again = square(page, '再來一局');
  while (!(await again.isVisible())) await playTurn(page);
  await expect(status(page)).toContainText(/獲勝|和棋/);
  expect(await page.locator('.captured-token').count()).toBeGreaterThan(0);
  await again.click();
  await expect(facedown(page)).toHaveCount(32);
});

test('local dark chess draw offer supports decline cooldown and agreement', async ({ page, isMobile }) => {
  await page.goto('/dark');
  if (isMobile) await page.setViewportSize({ width: 844, height: 390 });
  const offerDraw = page.getByRole('button', { name: '求和' });
  await expect(offerDraw).toBeDisabled();
  await square(page, '蓋住的棋子 a0').click();
  await square(page, '蓋住的棋子 a1').click();
  await expect(offerDraw).toBeEnabled();

  await offerDraw.click();
  await expect(status(page)).toContainText('提出求和');
  await page.getByRole('button', { name: '拒絕' }).click();
  await expect(status(page)).toContainText('對方不同意和棋');
  await expect(offerDraw).toBeDisabled();

  for (const sq of ['b0', 'b1', 'c0', 'c1', 'd0', 'd1']) {
    await square(page, `蓋住的棋子 ${sq}`).click();
  }
  await expect(offerDraw).toBeEnabled();
  await offerDraw.click();
  await page.getByRole('button', { name: '同意和棋' }).click();
  await expect(status(page)).toContainText('和棋，雙方同意和棋');
  await expect(page.getByRole('button', { name: '再來一局' })).toBeVisible();
});

test('the computer answers in dark chess', async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.goto('/dark/computer');
  if (isMobile) {
    const prompt = page.getByRole('heading', { name: '請將裝置轉為橫向' });
    await expect(prompt).toBeVisible();
    for (const viewport of [{ width: 844, height: 390 }, { width: 667, height: 375 }]) {
      await page.setViewportSize(viewport);
      await expect(prompt).toBeHidden();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(viewport.height);
    }
    await page.setViewportSize({ width: 844, height: 390 });
  }
  await page.getByText('困難', { exact: true }).click();
  await page.getByRole('button', { name: '開始對弈' }).click();
  if (isMobile) {
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await expect(page.getByRole('group', { name: '棋盤' })).toBeInViewport({ ratio: 1 });
    for (const control of await page.locator('.actions button:visible, .actions a:visible').all()) {
      await expect(control).toBeInViewport({ ratio: 1 });
    }
  }
  for (let round = 0; round < 3; round++) {
    await playTurn(page);
    await expect(status(page)).toContainText('輪到你走棋', { timeout: 10_000 });
  }
  expect(await facedown(page).count()).toBeLessThan(32);
  expect(errors).toEqual([]);
});

test('two browsers finish a game that a visitor follows and that can be replayed', async ({ browser, isMobile }) => {
  test.setTimeout(240_000);
  const { first, second, visitor, link } = await startOnline(browser, isMobile);
  await visitor.goto(link.replace('/room/', '/watch/'));
  await expect(visitor.getByRole('heading', { name: '暗棋' })).toBeVisible();

  await square(first, '蓋住的棋子 c2').click();
  for (const page of [first, second]) {
    await expect(square(page, '蓋住的棋子 c2')).toHaveCount(0);
    await expect(status(page)).toContainText('還有 31 枚沒翻開');
  }
  await expect(record(visitor)).toContainText('c2 翻出');
  await expect(square(first, '悔棋')).toHaveCount(0);
  await expect(first.getByRole('list', { name: '棋譜' })).toHaveCount(0);

  // Coming back must neither lose the game nor bring anything else to light.
  await second.reload();
  await expect(square(second, '蓋住的棋子 c2')).toHaveCount(0);
  await expect(second.getByRole('button', { name: /^蓋住的棋子/ })).toHaveCount(31);

  const over = square(first, '再來一局');
  while (!(await over.isVisible())) {
    await playTurn(first);
    await playTurn(second);
    await first.waitForTimeout(100);
  }
  const outcome = /獲勝|和棋/;
  for (const page of [first, second, visitor]) await expect(status(page)).toContainText(outcome);
  expect(await visitor.locator('.piece').count()).toBe(await first.locator('.piece').count());

  await first.getByRole('link', { name: '復盤' }).click();
  await expect(status(first)).toContainText(outcome);
  await square(first, '開局').click();
  await expect(first.locator('.piece-hidden')).toHaveCount(32);
});

test('everything fits a phone, and the controls are in view', async ({ browser, isMobile }) => {
  test.skip(!isMobile, 'phones only');
  const { first, second, visitor, link } = await startOnline(browser, isMobile);
  for (let i = 0; i < 16; i++) {
    const page = i % 2 === 0 ? first : second;
    await expect(status(page)).toContainText('輪到你走棋');
    await playTurn(page);
    await expect(status(page)).toContainText('等待對方走棋');
  }
  await visitor.goto(link.replace('/room/', '/watch/'));
  await expect(record(visitor)).toContainText('翻出');
  for (const page of [first, visitor]) {
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const control of await page.locator('.actions button:visible').all()) await expect(control).toBeInViewport({ ratio: 1 });
  }
  for (const path of ['/', '/dark', '/dark/computer']) {
    await visitor.goto(path);
    expect(await overflow(visitor)).toBeLessThanOrEqual(0);
  }
});
