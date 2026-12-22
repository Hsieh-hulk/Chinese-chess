import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const GOOGLE_PORT = 4174;

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL: `http://localhost:${PORT}`, channel: 'chrome', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: 'chrome' } },
  ],
  webServer: [
    {
      // Stands in for Google.
      command: `node e2e/fakeGoogle.ts ${GOOGLE_PORT}`,
      url: `http://localhost:${GOOGLE_PORT}/jwks`,
      reuseExistingServer: false,
    },
    {
      // The real server, serving the built app just as in production.
      command: 'npm run build && npm start',
      env: {
        PORT: String(PORT),
        PUBLIC_URL: `http://localhost:${PORT}`,
        GOOGLE_CLIENT_ID: 'client',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        GOOGLE_ISSUER: `http://localhost:${GOOGLE_PORT}`,
      },
      url: `http://localhost:${PORT}/healthz`,
      reuseExistingServer: false,
    },
  ],
});
