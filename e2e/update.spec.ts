import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { migrate } from '../apps/server/src/db/migrate.ts';
import { createPgliteDatabase } from '../apps/server/src/db/pglite.ts';
import { createRecords } from '../apps/server/src/records.ts';
import { createMemoryStore } from '../apps/server/src/roomStore.ts';
import { startServer } from '../apps/server/src/server.ts';
import { play, record } from './helpers.ts';

const PORT = 4175;

test.skip(({ isMobile }) => isMobile, 'uses a fixed port');

test('a game carries on across a server update', async ({ browser }) => {
  test.setTimeout(60_000);
  const db = await createPgliteDatabase();
  await migrate(db);
  const options = {
    port: PORT, sessionSecret: 'x'.repeat(32), store: createMemoryStore(), records: createRecords(db), google: null,
    webRoot: fileURLToPath(new URL('../apps/web/dist', import.meta.url)), trustedProxies: 0,
  };
  const old = await startServer(options);
  const [red, black] = [await (await browser.newContext()).newPage(), await (await browser.newContext()).newPage()];
  await red.goto(`http://localhost:${PORT}/`);
  await red.getByText('紅方', { exact: true }).click();
  await red.getByRole('button', { name: '建立房間' }).click();
  await expect(red.getByRole('heading', { name: '等待對手' })).toBeVisible();
  await black.goto(red.url());
  await play(red, '紅方炮 h2', 'e2');
  await expect(record(black)).toContainText('炮二平五');

  await old.retire();
  await expect(black.getByRole('status')).toContainText('重新連線');
  // Long enough for the players to be turned away by the retired server.
  await black.waitForTimeout(3_000);
  await old.close();
  const updated = await startServer(options);

  await expect(black.getByRole('status')).toContainText('輪到你走棋', { timeout: 20_000 });
  await play(black, '黑方馬 h9', 'g7');
  await expect(record(red)).toContainText('馬8進7', { timeout: 20_000 });
  await updated.close();
  await db.close();
});
