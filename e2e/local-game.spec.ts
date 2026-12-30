import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { record, square } from './helpers.ts';

/** Page coordinates of an intersection, with red at the bottom. */
async function pointOf(page: Page, name: string): Promise<{ x: number; y: number }> {
  const board = (await page.getByRole('group', { name: '棋盤' }).boundingBox())!;
  const file = name.charCodeAt(0) - 'a'.charCodeAt(0);
  const rank = Number(name[1]);
  return {
    x: board.x + ((48 + file * 66) / 624) * board.width,
    y: board.y + ((48 + (9 - rank) * 66) / 690) * board.height,
  };
}

async function drag(page: Page, from: string, to: string): Promise<void> {
  const start = await pointOf(page, from);
  const end = await pointOf(page, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/local');
});

test('two players trade moves by selecting a piece and a destination', async ({ page }) => {
  await square(page, '紅方炮 h2').click();
  await square(page, '走到 e2').click();
  await expect(record(page)).toContainText('炮二平五');

  await square(page, '黑方馬 h9').click();
  await square(page, '走到 g7').click();
  await expect(record(page)).toContainText('馬8進7');
  await expect(page.getByRole('status')).toContainText('輪到紅方');
});

test('a piece can be dragged, and an illegal drop returns it', async ({ page }) => {
  await drag(page, 'h2', 'd4');
  await expect(page.getByRole('status')).toContainText('輪到紅方');
  await drag(page, 'h2', 'e2');
  await expect(record(page)).toContainText('炮二平五');

  // The next ordinary click must still work after a drag.
  await square(page, '黑方馬 h9').click();
  await expect(square(page, /^走到/)).toHaveCount(2);
});

test('touch taps play a move', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only');
  await square(page, '紅方傌 h0').tap();
  await square(page, '走到 g2').tap();
  await expect(record(page)).toContainText('傌二進三');
});

test('undo and flip', async ({ page }) => {
  await square(page, '紅方兵 e3').click();
  await square(page, '走到 e4').click();
  await square(page, '翻轉棋盤').click();
  await expect(page.locator('[data-player]').last()).toHaveAttribute('data-player', 'black');
  await square(page, '悔棋').click();
  await expect(page.getByRole('status')).toContainText('輪到紅方');
  await expect(record(page)).not.toContainText('兵五進一');
});

test('the page never scrolls sideways and loads without errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});

test('a drop uses the release point even when it follows the last move at once', async ({ page }) => {
  const [start, wrong, end] = await Promise.all(['h2', 'f2', 'e2'].map((name) => pointOf(page, name)));
  await page.mouse.move(start!.x, start!.y);
  await page.mouse.down();
  await page.mouse.move(wrong!.x, wrong!.y, { steps: 4 });
  await Promise.all([page.mouse.move(end!.x, end!.y), page.mouse.up()]);
  await expect(record(page)).toContainText('炮二平五');
});

test('releasing outside the board ends the drag', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse only');
  const start = await pointOf(page, 'a0');
  const empty = await pointOf(page, 'a1');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(2, start.y);
  await page.mouse.up();
  await page.mouse.move(empty.x, empty.y, { steps: 3 });
  await expect(page.locator('.is-dragged')).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText('輪到紅方');
});

test.describe('touch dragging', () => {
  test.skip(({ isMobile }) => !isMobile, 'touch only');

  type Touch = { x: number; y: number; id: number };
  const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Touch[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints });

  async function slide(cdp: CDPSession, from: { x: number; y: number }, to: { x: number; y: number }) {
    await touch(cdp, 'touchStart', [{ ...from, id: 0 }]);
    for (let step = 1; step <= 8; step++) {
      const at = (a: number, b: number) => a + ((b - a) * step) / 8;
      await touch(cdp, 'touchMove', [{ x: at(from.x, to.x), y: at(from.y, to.y), id: 0 }]);
    }
  }

  test('a finger can drag a piece', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await slide(cdp, await pointOf(page, 'h2'), await pointOf(page, 'h6'));
    await touch(cdp, 'touchEnd', []);
    await expect(record(page)).toContainText('炮二進四');
  });

  test('a second finger does not drop the piece', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const end = await pointOf(page, 'e2');
    await slide(cdp, await pointOf(page, 'h2'), end);
    // DevTools cannot lift one finger of several, so the second pointer is dispatched directly.
    await page.evaluate(() => {
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 999, pointerType: 'touch' }));
    });
    await expect(page.locator('.is-dragged')).toHaveCount(1);
    await expect(record(page)).not.toContainText('炮');
    await touch(cdp, 'touchEnd', []);
    await expect(record(page)).toContainText('炮二平五');
  });
});

test.describe('layout', () => {
  test.skip(({ isMobile }) => isMobile, 'sizes are set explicitly');

  for (const [width, height] of [[320, 568], [844, 390], [900, 1000], [1024, 1366], [1024, 768], [1920, 1080]] as const) {
    test(`the whole board is reachable at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const board = (await page.getByRole('group', { name: '棋盤' }).boundingBox())!;
      const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(board.x).toBeGreaterThanOrEqual(0);
      expect(pageWidth).toBeLessThanOrEqual(width);
      expect(board.height).toBeLessThanOrEqual(height);
    });
  }

  for (const [width, height] of [[844, 390], [667, 375]] as const) {
    test(`fits board and actions including 回大廳 in one landscape screen at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await expect(page.getByRole('link', { name: '回大廳' })).toBeVisible();
      const metrics = await page.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        scrollH: document.documentElement.scrollHeight,
      }));
      expect(metrics.scrollW).toBeLessThanOrEqual(width);
      expect(metrics.scrollH).toBeLessThanOrEqual(height);
      await expect(page.getByRole('group', { name: '棋盤' })).toBeInViewport({ ratio: 1 });
      const actions = page.locator('.actions button, .actions a');
      const count = await actions.count();
      expect(count).toBeGreaterThanOrEqual(6);
      for (let i = 0; i < count; i++) {
        const control = actions.nth(i);
        await expect(control).toBeInViewport({ ratio: 1 });
        const box = (await control.boundingBox())!;
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    });
  }
});
