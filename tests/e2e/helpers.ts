import type { Page } from '@playwright/test'

export async function loginAsUserId(page: Page, userId: number | string): Promise<void> {
  await page.context().addCookies([
    {
      name: 'kachalka.userId',
      value: String(userId),
      url: 'http://localhost:3111',
    },
  ])
}

export async function loginAsBruno(page: Page): Promise<void> {
  await loginAsUserId(page, 1)
}

export async function logout(page: Page): Promise<void> {
  await page.context().clearCookies()
}
