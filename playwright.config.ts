import { defineConfig } from '@playwright/test'

import { getE2eBaseUrl } from './tests/e2e/e2e-config'

// Today saves on a debounce — DEBOUNCE_MS in src/app/today/page.tsx is 5000 ms.
// 15000 ms is 3x one window: enough for a test that types once and waits, not
// enough for one that drives two or three separate saves. Those need their own
// test.setTimeout.
const SAVE_DEBOUNCE_TIMEOUT_MS = 15_000

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: SAVE_DEBOUNCE_TIMEOUT_MS,
  expect: {
    timeout: SAVE_DEBOUNCE_TIMEOUT_MS,
  },
  use: {
    baseURL: getE2eBaseUrl(),
    screenshot: 'only-on-failure',
    // 'on-first-retry' needs a retry to keep a trace for, and this file sets no
    // `retries`, so the default of 0 meant a killed test left a screenshot and
    // nothing else. A trace is the only artifact that names the step which ate
    // the budget, so it is retained on the failure itself.
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
    },
  ],
})
