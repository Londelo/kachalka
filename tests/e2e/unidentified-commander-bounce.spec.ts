import Database from 'better-sqlite3'
import { test, expect } from '@playwright/test'
import type { Page, Response } from '@playwright/test'
import { loginAsUserId, travelTo } from './helpers'

const db = new Database('data/kachalka.db')
db.pragma('foreign_keys = ON')

test.beforeEach(() => {
  db.exec('DELETE FROM workout_logs')
  db.exec('DELETE FROM user_routines')
  db.exec('DELETE FROM exercises')
  db.exec('DELETE FROM users')
  db.exec('DELETE FROM sqlite_sequence')
})

const ROUTES = [
  { path: '/today', heading: "TODAY'S BATTLE" },
  { path: '/plan', heading: 'MY BATTLE PLAN' },
  { path: '/history', heading: 'WAR LOGS' },
  { path: '/progress', heading: 'FORCE PROGRESSION' },
]

const ERROR_SURFACES = [
  'Application error',
  'Unhandled Runtime Error',
  'Something went wrong',
  'Minified React error',
  'Stack trace',
]

const NAVIGATION_NOISE = /Maximum update depth|Too many redirects|infinite loop|Navigation failed because page was closed/i

function seedCommander(name: string): number {
  const info = db
    .prepare(
      "INSERT INTO users (name, created_at, is_active) VALUES (?, CAST(strftime('%s','now') AS INTEGER), 1)",
    )
    .run(name)
  return Number(info.lastInsertRowid)
}

function deleteCommander(id: number): void {
  db.prepare('DELETE FROM users WHERE id = ?').run(id)
}

// Bruno is seeded and then removed so that "no Bruno anywhere" is a claim about a
// commander who genuinely existed, not about a name that was never in the database.
// Alpha stays alive so the picker is never empty — a bounce must land on a usable page.
function seedDeletedBrunoAndALiveAlpha(): number {
  const bruno = seedCommander('Bruno')
  deleteCommander(bruno)
  seedCommander('Alpha')
  return bruno
}

function collectErrorSurfaces(page: Page): string[] {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`)
  })
  return problems
}

function selectCommanderHeading(page: Page) {
  return page.getByRole('heading', { name: 'SELECT COMMANDER' })
}

// Standing on the picker with no identity anywhere. Says nothing about any particular commander
// being gone: a commander who is still in the database is legitimately offered as a card here.
async function expectBouncedToSelectCommander(page: Page): Promise<void> {
  await expect(page).toHaveURL('/')
  await expect(selectCommanderHeading(page)).toBeVisible()

  await expect(page.locator('#user-selection-main')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add User' })).toBeVisible()

  await expect(page.locator('[data-id="header-commander-name"]')).toHaveCount(0)

  const body = await page.locator('body').innerText()
  for (const surface of ERROR_SURFACES) {
    expect(body, `the page must not surface "${surface}"`).not.toContain(surface)
  }
}

// Only sound for a commander who is no longer in the database — their name must survive nowhere.
async function expectNoTraceOfCommander(page: Page, name: string): Promise<void> {
  await expect(page.locator('#app-main').getByText(name)).toHaveCount(0)
  await expect(page.locator('#user-cards-grid').getByRole('button', { name })).toHaveCount(0)
  await expect(page.locator('#app-header')).not.toContainText(name)
}

async function expectStandingOnSelectCommander(page: Page, response: Response | null): Promise<void> {
  expect(response, 'the navigation itself must not be a server error').not.toBeNull()
  expect(response!.status(), `the navigation returned ${response!.status()}`).toBeLessThan(500)

  await expectBouncedToSelectCommander(page)
  await expectNoTraceOfCommander(page, 'Bruno')
}

async function openAndCloseTheAddUserFlow(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Add User' }).click()
  await expect(page.locator('#add-user-modal')).toBeVisible()
  await page.locator('#add-user-cancel').click()
  await expect(page.locator('#add-user-modal')).toBeHidden()
}

test('a person with no saved choice is bounced from /today to SELECT COMMANDER', async ({ page }) => {
  const problems = collectErrorSurfaces(page)
  seedDeletedBrunoAndALiveAlpha()
  await page.context().clearCookies()

  const response = await page.goto('/today')
  await expectStandingOnSelectCommander(page, response)

  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

test('a saved choice naming a deleted commander is bounced to SELECT COMMANDER', async ({ page }) => {
  const problems = collectErrorSurfaces(page)
  const bruno = seedDeletedBrunoAndALiveAlpha()
  await loginAsUserId(page, String(bruno))

  const response = await page.goto('/today')
  await expectStandingOnSelectCommander(page, response)

  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

test('an empty saved choice is bounced to SELECT COMMANDER', async ({ page }) => {
  const problems = collectErrorSurfaces(page)
  seedDeletedBrunoAndALiveAlpha()
  await loginAsUserId(page, '')

  const saved = (await page.context().cookies()).filter((c) => c.name === 'kachalka.userId')
  expect(saved, 'the empty saved choice must actually be in the browser to be rejected').toHaveLength(1)
  expect(saved[0].value).toBe('')

  const response = await page.goto('/today')
  await expectStandingOnSelectCommander(page, response)

  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

test('a non-numeric saved choice is bounced to SELECT COMMANDER', async ({ page }) => {
  const problems = collectErrorSurfaces(page)
  seedDeletedBrunoAndALiveAlpha()
  await loginAsUserId(page, 'abc')

  const response = await page.goto('/today')
  await expectStandingOnSelectCommander(page, response)

  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

test('an exponent-shaped saved choice is bounced to SELECT COMMANDER', async ({ page }) => {
  const problems = collectErrorSurfaces(page)
  seedDeletedBrunoAndALiveAlpha()
  await loginAsUserId(page, '1e3')

  const response = await page.goto('/today')
  await expectStandingOnSelectCommander(page, response)

  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

test('every screen bounces a person the app cannot identify', async ({ page }) => {
  const problems = collectErrorSurfaces(page)
  seedDeletedBrunoAndALiveAlpha()
  await page.context().clearCookies()

  for (const route of ROUTES) {
    const response = await page.goto(route.path)
    await expectStandingOnSelectCommander(page, response)
  }

  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

test('the bounce is a replace, so Back does not resurrect the bounced-from screen', async ({ page }) => {
  collectErrorSurfaces(page)
  seedDeletedBrunoAndALiveAlpha()
  await page.context().clearCookies()

  // A real prior entry, so Back has somewhere to go: if the bounce pushed, Back lands
  // on /today; if it replaced, /today is not in the stack at all and Back stays on /.
  await page.goto('/')
  await page.goto('/today')
  await expect(page).toHaveURL('/')
  await expect(selectCommanderHeading(page)).toBeVisible()

  await page.goBack()

  await expect(page).toHaveURL('/')
  expect(page.url()).not.toBe('http://localhost:3111/today')
  await expect(selectCommanderHeading(page)).toBeVisible()
  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toHaveCount(0)
})

test('a bogus saved choice on SELECT COMMANDER does not loop and leaves the picker usable', async ({ page }) => {
  const problems = collectErrorSurfaces(page)
  seedCommander('Alpha')
  await loginAsUserId(page, 'abc')

  const documents: string[] = []
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) documents.push(new URL(frame.url()).pathname)
  })

  await page.goto('/')

  await expect(page).toHaveURL('/')
  await expect(selectCommanderHeading(page)).toBeVisible()
  const alphaCard = page.locator('#user-cards-grid').getByRole('button', { name: 'Alpha' })
  await expect(alphaCard).toBeVisible()
  await expect(alphaCard).toBeEnabled()

  await openAndCloseTheAddUserFlow(page)

  await expect(page).toHaveURL('/')
  await expect(selectCommanderHeading(page)).toBeVisible()
  expect(documents.filter((path) => path !== '/'), 'the picker must never navigate the person away').toEqual([])
  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

test('a person with a valid saved choice is never bounced', async ({ page }) => {
  const problems = collectErrorSurfaces(page)
  const bruno = seedCommander('Bruno')
  await loginAsUserId(page, bruno)

  for (const route of ROUTES) {
    await page.goto(route.path)
    await expect(page).toHaveURL(route.path)
    await expect(page.getByRole('heading', { name: route.heading })).toBeVisible({ timeout: 10000 })
  }

  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

test('deleting the chosen commander mid-session bounces the next navigation with no stale identity', async ({ page }) => {
  const problems = collectErrorSurfaces(page)
  const bruno = seedCommander('Bruno')
  seedCommander('Alpha')
  await loginAsUserId(page, bruno)

  await page.goto('/today')
  await expect(page).toHaveURL('/today')
  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toBeVisible({ timeout: 10000 })

  deleteCommander(bruno)
  await travelTo(page, 'PLAN')

  await expectBouncedToSelectCommander(page)
  await expectNoTraceOfCommander(page, 'Bruno')
  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

test('a commander deleted mid-session is bounced by a deep link that asks the server for a new document', async ({
  page,
}) => {
  const problems = collectErrorSurfaces(page)
  const bruno = seedCommander('Bruno')
  seedCommander('Alpha')
  await loginAsUserId(page, bruno)

  await page.goto('/today')
  await expect(page).toHaveURL('/today')
  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toBeVisible({ timeout: 10000 })

  deleteCommander(bruno)
  const response = await page.goto('/plan')

  await expectStandingOnSelectCommander(page, response)
  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

// Both cookie-state travels below go to FORCE PROGRESSION: it is the one screen whose client-side
// transition the server does not re-render, so the guard's own re-read is the only thing that can
// bounce it. /history and /plan bounce from a stale server prop alone, so a test that travels there
// passes even when the guard never fires.
test('a saved choice that vanishes mid-session is bounced the moment the person presses a drawer link', async ({
  page,
}) => {
  const problems = collectErrorSurfaces(page)
  const bruno = seedCommander('Bruno')
  seedCommander('Alpha')
  await loginAsUserId(page, bruno)

  await page.goto('/today')
  await expect(page).toHaveURL('/today')
  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toBeVisible({ timeout: 10000 })
  await expect(page.locator('[data-id="header-commander-name"]')).toHaveText('Bruno')

  await page.context().clearCookies()
  await travelTo(page, 'PROGRESS')

  await expectBouncedToSelectCommander(page)
  await expect(page.getByRole('heading', { name: 'FORCE PROGRESSION' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toHaveCount(0)
  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

test('a saved choice that turns to nonsense mid-session is bounced the moment the person presses a drawer link', async ({
  page,
}) => {
  const problems = collectErrorSurfaces(page)
  const bruno = seedCommander('Bruno')
  seedCommander('Alpha')
  await loginAsUserId(page, bruno)

  await page.goto('/today')
  await expect(page).toHaveURL('/today')
  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toBeVisible({ timeout: 10000 })
  await expect(page.locator('[data-id="header-commander-name"]')).toHaveText('Bruno')

  await loginAsUserId(page, 'abc')
  await travelTo(page, 'PROGRESS')

  await expectBouncedToSelectCommander(page)
  await expect(page.getByRole('heading', { name: 'FORCE PROGRESSION' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toHaveCount(0)
  expect(problems.filter((p) => NAVIGATION_NOISE.test(p))).toEqual([])
})

test('arriving on SELECT COMMANDER with no saved choice leaves the cookie absent', async ({ page }) => {
  collectErrorSurfaces(page)
  seedCommander('Bruno')
  await page.context().clearCookies()

  await page.goto('/')
  await expect(selectCommanderHeading(page)).toBeVisible()
  await expect(page.locator('#user-cards-grid').getByRole('button', { name: 'Bruno' })).toBeVisible()

  await openAndCloseTheAddUserFlow(page)

  const saved = (await page.context().cookies()).filter((c) => c.name === 'kachalka.userId')
  expect(saved, 'nobody tapped a card, so nothing may have saved a commander').toEqual([])
})
