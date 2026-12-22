import type { Locator, Page } from '@playwright/test';

export const square = (page: Page, name: string | RegExp): Locator => page.getByRole('button', { name });
export const record = (page: Page): Locator => page.getByRole('list', { name: '棋譜' });

export async function play(page: Page, piece: string, target: string): Promise<void> {
  await square(page, piece).click();
  await square(page, `走到 ${target}`).click();
}
