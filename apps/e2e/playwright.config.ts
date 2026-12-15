import { defineConfig, devices } from '@playwright/test';

/**
 * One test suite, run against every adapter's demo. Both demos render the same generated data,
 * so any difference in behavior between React and Angular fails here.
 */
const adapters = [
  { name: 'react', port: 4173, path: '/', command: 'pnpm --filter demo-react preview' },
  { name: 'angular', port: 4174, path: '/angular/', command: 'pnpm --filter demo-angular preview' },
].filter((a) => !process.env['ADAPTER'] || process.env['ADAPTER'] === a.name);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: { trace: 'on-first-retry' },
  projects: adapters.map((a) => ({
    name: a.name,
    use: {
      ...devices['Desktop Chrome'],
      baseURL: `http://localhost:${a.port}${a.path}`,
      viewport: { width: 1280, height: 800 },
    },
  })),
  webServer: adapters.map((a) => ({
    command: a.command,
    url: `http://localhost:${a.port}${a.path}`,
    reuseExistingServer: !process.env['CI'],
    cwd: '../..',
  })),
});
