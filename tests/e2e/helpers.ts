import { expect, type Page } from '@playwright/test'

import { getE2eBaseUrl } from './e2e-config'

export type DrawerTab = 'WORKOUT' | 'HISTORY' | 'PROGRESS' | 'PLAN'

export async function loginAsUserId(page: Page, userId: number | string): Promise<void> {
  await page.context().addCookies([
    {
      name: 'kachalka.userId',
      value: String(userId),
      url: getE2eBaseUrl(),
    },
  ])
}

export async function loginAsBruno(page: Page): Promise<void> {
  await loginAsUserId(page, 1)
}

export async function logout(page: Page): Promise<void> {
  await page.context().clearCookies()
}

// The drawer's <Link> is the app's own navigation and the only way a person moves between the four
// screens. A page.goto() discards the client tree and re-runs the layout, so it cannot express
// anything that happens mid-session — a bounce proven with it proves nothing about a click.
export async function travelTo(page: Page, tab: DrawerTab): Promise<void> {
  await page.locator('#header-nav-btn').click()
  await expect(page.locator('aside')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
  await page.locator('aside nav').getByRole('link', { name: tab }).click()
}
