import { defineConfig, devices } from '@playwright/test';

const API_PORT = 4100;
const WEB_PORT = 5180;

/**
 * Browser end-to-end test of the main flow, against the real server and web
 * app on their own ports and a throwaway database (server/data/e2e.db).
 * First run on a machine: `pnpm exec playwright install chromium`.
 */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      // Fresh database every run.
      command:
        "node -e \"for (const f of ['','-wal','-shm']) require('fs').rmSync('data/e2e.db'+f,{force:true})\" && node --import tsx src/index.ts",
      cwd: '../server',
      url: `http://localhost:${API_PORT}/health`,
      env: {
        PORT: String(API_PORT),
        DB_URL: './data/e2e.db',
        LOG_LEVEL: 'warn',
        CORS_ORIGINS: `http://localhost:${WEB_PORT}`,
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `node node_modules/vite/bin/vite.js --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      env: { API_PROXY_TARGET: `http://localhost:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
