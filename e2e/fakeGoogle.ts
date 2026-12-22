import { startFakeOidc } from '../apps/server/test/fakeOidc.ts';

await startFakeOidc(Number(process.argv[2]));
