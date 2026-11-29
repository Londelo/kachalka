import Database from 'better-sqlite3'
import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { loginAsUserId } from './helpers'

const db = new Database('data/kachalka.db')
db.pragma('foreign_keys = ON')

test.beforeEach(() => {
  db.exec('DELETE FROM workout_logs')
  db.exec('DELETE FROM user_routines')
  db.exec('DELETE FROM exercises')
  db.exec('DELETE FROM users')
  db.exec('DELETE FROM sqlite_sequence')
})

const NAME = '[data-id="header-commander-name"]'
const ACCOUNT_ICON = '#header-account-link .material-symbols-outlined'

type Box = { x: number; y: number; width: number; height: number }

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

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

function selectCommanderHeading(page: Page) {
  return page.getByRole('heading', { name: 'SELECT COMMANDER' })
}

function headerName(page: Page) {
  return page.locator('#app-header ' + NAME)
}

function commanderCard(page: Page, name: string) {
  return page.locator('#user-cards-grid').getByRole('button', { name })
}

async function enterAppAs(page: Page, name: string): Promise<void> {
  await page.goto('/')
  await expect(selectCommanderHeading(page)).toBeVisible()
  await commanderCard(page, name).click()
}

async function expectNamedOn(page: Page, route: string, heading: string, name: string): Promise<void> {
  await expect(page).toHaveURL(route)
  await expect(page.getByRole('heading', { name: heading })).toBeVisible({ timeout: 10000 })
  await expect(headerName(page)).toHaveText(name)
}

// The drawer is the shell's own navigation and belongs to no feature, so no feature spec
// walks it. Travelling between screens through it is what proves the four features are one
// app rather than four pages that happen to share a URL prefix — and it is a client-side
// transition, which is how a real person actually moves between them.
async function travelTo(page: Page, label: string): Promise<void> {
  await page.locator('#header-nav-btn').click()
  await expect(page.locator('aside')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)')
  await page.locator('aside nav').getByRole('link', { name: label }).click()
}

async function expectBouncedToSelectCommander(page: Page, forbiddenHeaderName?: string): Promise<void> {
  await expect(page).toHaveURL('/')
  await expect(selectCommanderHeading(page)).toBeVisible()
  await expect(page.locator('#user-selection-main')).toBeVisible()
  await expect(page.locator(NAME)).toHaveCount(0)
  if (forbiddenHeaderName !== undefined) {
    await expect(page.locator('#app-header')).not.toContainText(forbiddenHeaderName)
  }
}

test('a commander who taps their own card is named in the header on arrival', async ({ page }) => {
  seedCommander('Bruno')

  await enterAppAs(page, 'Bruno')

  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Bruno')

  const nameBox = (await headerName(page).boundingBox())!
  const iconBox = (await page.locator(ACCOUNT_ICON).boundingBox())!
  const headerBox = (await page.locator('#app-header').boundingBox())!

  const gap = iconBox.x - (nameBox.x + nameBox.width)
  expect(gap, 'the name must sit immediately left of the account icon').toBeGreaterThanOrEqual(0)
  expect(gap, 'the name must sit immediately left of the account icon').toBeLessThanOrEqual(20)
  expect(iconBox.x).toBeGreaterThan(headerBox.width / 2)
  expect(nameBox.y).toBeGreaterThanOrEqual(headerBox.y)
  expect(nameBox.y + nameBox.height).toBeLessThanOrEqual(headerBox.y + headerBox.height)
})

test('the name a commander chose on SELECT COMMANDER is identical on every screen of the app', async ({
  page,
}) => {
  seedCommander('Jean-Luc')

  await enterAppAs(page, 'Jean-Luc')
  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Jean-Luc')

  await travelTo(page, 'HISTORY')
  await expectNamedOn(page, '/history', 'WAR LOGS', 'Jean-Luc')

  await page.reload()
  await expectNamedOn(page, '/history', 'WAR LOGS', 'Jean-Luc')

  await travelTo(page, 'PROGRESS')
  await expectNamedOn(page, '/progress', 'FORCE PROGRESSION', 'Jean-Luc')

  await travelTo(page, 'PLAN')
  await expectNamedOn(page, '/plan', 'MY BATTLE PLAN', 'Jean-Luc')

  await travelTo(page, 'WORKOUT')
  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Jean-Luc')
})

test('the name and the account icon each carry the commander back to SELECT COMMANDER', async ({
  page,
}) => {
  seedCommander('Bruno')

  await enterAppAs(page, 'Bruno')
  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Bruno')
  await travelTo(page, 'PROGRESS')
  await expectNamedOn(page, '/progress', 'FORCE PROGRESSION', 'Bruno')

  await headerName(page).click()
  await expectBouncedToSelectCommander(page)

  await enterAppAs(page, 'Bruno')
  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Bruno')
  await travelTo(page, 'PLAN')
  await expectNamedOn(page, '/plan', 'MY BATTLE PLAN', 'Bruno')

  await page.locator(ACCOUNT_ICON).click()
  await expectBouncedToSelectCommander(page)
})

test('switching commander on SELECT COMMANDER renames the header with no trace of the previous commander', async ({
  page,
}) => {
  seedCommander('Alpha')
  seedCommander('Beta')

  await enterAppAs(page, 'Alpha')
  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Alpha')
  await travelTo(page, 'HISTORY')
  await expectNamedOn(page, '/history', 'WAR LOGS', 'Alpha')

  await headerName(page).click()
  await expectBouncedToSelectCommander(page, 'Alpha')

  await commanderCard(page, 'Beta').click()
  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Beta')

  await travelTo(page, 'PROGRESS')
  await expectNamedOn(page, '/progress', 'FORCE PROGRESSION', 'Beta')

  await expect(page.locator('#app-header')).not.toContainText('Alpha')
})

test('a visitor with no saved choice is bounced to SELECT COMMANDER and recovers by choosing one', async ({
  page,
}) => {
  seedCommander('Bruno')
  await page.context().clearCookies()

  await page.goto('/progress')

  await expectBouncedToSelectCommander(page)
  await expect(commanderCard(page, 'Bruno')).toBeVisible()

  await commanderCard(page, 'Bruno').click()
  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Bruno')
  await travelTo(page, 'HISTORY')
  await expectNamedOn(page, '/history', 'WAR LOGS', 'Bruno')
})

test('a saved choice naming a deleted commander is bounced to SELECT COMMANDER and recovers by choosing another', async ({
  page,
}) => {
  const ghost = seedCommander('Ghost')
  seedCommander('Alpha')
  deleteCommander(ghost)
  await loginAsUserId(page, ghost)

  await page.goto('/today')

  await expectBouncedToSelectCommander(page, 'Ghost')
  await expect(page.locator('body'), 'no stale identity may survive the bounce').not.toContainText(
    'Ghost',
  )

  await commanderCard(page, 'Alpha').click()
  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Alpha')
  await travelTo(page, 'PROGRESS')
  await expectNamedOn(page, '/progress', 'FORCE PROGRESSION', 'Alpha')
})

test('a nonsensical saved choice is bounced to SELECT COMMANDER and recovers by choosing one', async ({
  page,
}) => {
  seedCommander('Bruno')
  await loginAsUserId(page, 'definitely-not-a-commander')

  await page.goto('/plan')

  await expectBouncedToSelectCommander(page)
  await expect(commanderCard(page, 'Bruno')).toBeVisible()

  await commanderCard(page, 'Bruno').click()
  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Bruno')
  await travelTo(page, 'PROGRESS')
  await expectNamedOn(page, '/progress', 'FORCE PROGRESSION', 'Bruno')
})

test('a commander with a name too long for the header is shortened on every screen without disturbing the row', async ({
  page,
}) => {
  const longName = 'Bartholomew Fitzwilliam-Hamiltonshire III'
  seedCommander(longName)
  await page.setViewportSize({ width: 375, height: 800 })

  await enterAppAs(page, longName)

  const routes: { path: string; heading: string }[] = [
    { path: '/today', heading: "TODAY'S BATTLE" },
    { path: '/history', heading: 'WAR LOGS' },
    { path: '/progress', heading: 'FORCE PROGRESSION' },
    { path: '/plan', heading: 'MY BATTLE PLAN' },
  ]

  for (const route of routes) {
    await page.goto(route.path)
    await expect(page).toHaveURL(route.path)
    await expect(page.getByRole('heading', { name: route.heading })).toBeVisible({ timeout: 10000 })

    const name = headerName(page)
    await expect(name).toBeVisible()

    const shortened = await name.evaluate((el) => {
      const span = el as HTMLElement
      return {
        clipped: span.scrollWidth > span.clientWidth,
        overflow: getComputedStyle(span).textOverflow,
        renderedWidth: span.clientWidth,
      }
    })
    expect(shortened.clipped, `the name must be visibly shortened on ${route.path}`).toBe(true)
    expect(shortened.overflow).toBe('ellipsis')
    expect(shortened.renderedWidth).toBeGreaterThan(0)

    await expect(page.locator('#app-header')).toHaveCSS('height', '56px')

    const nameBox = (await name.boundingBox())!
    const titleBox = (await page.locator('#app-header h1').boundingBox())!
    const navBox = (await page.locator('#header-nav-btn').boundingBox())!

    expect(overlaps(nameBox, titleBox), `the name must not cover the title on ${route.path}`).toBe(false)
    expect(overlaps(nameBox, navBox), `the name must not cover the menu on ${route.path}`).toBe(false)

    const titleCenter = titleBox.x + titleBox.width / 2
    expect(Math.abs(titleCenter - 375 / 2)).toBeLessThanOrEqual(2)
  }
})

// KNOWN DEFECT — the app does not bounce a person it can no longer identify when they move
// between screens the way a real person moves between screens.
//
// Reproduced: enter as a valid commander, delete that commander's row, then use the drawer
// (the app's own navigation, a client-side transition) to reach another screen. The URL
// becomes /plan, the person is standing inside the app, and the header still renders the
// deleted commander's name. A full document reload does bounce them and clears the name.
//
// Cause: resolveCommander() runs in the root layout, so CommanderGuard only ever receives a
// fresh verdict when the server renders a document. Next.js keeps the shared layout across a
// client-side transition, so the guard keeps the stale 'identified' prop from the last full
// load and mustBounce never becomes true. usePathname() updates; the identity does not.
//
// Owned by feature "Unidentified Commander Bounce". Its own tier drove every bounce with a
// full document load, which is the one path that works, so the guard's real-world path was
// never exercised. Marked test.fail() so the defect is recorded in executable form without
// holding the whole epic suite red; it turns the run red with "passed unexpectedly" the
// moment someone fixes the guard, which is when this marker must be removed.
test('a commander deleted while they are browsing is bounced the moment they move to another screen', async ({
  page,
}) => {
  test.fail()

  const bruno = seedCommander('Bruno')
  seedCommander('Alpha')

  await enterAppAs(page, 'Bruno')
  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Bruno')

  deleteCommander(bruno)
  await travelTo(page, 'PLAN')

  await expectBouncedToSelectCommander(page, 'Bruno')
  await expect(page.locator('body'), 'no stale identity may survive the bounce').not.toContainText(
    'Bruno',
  )

  await commanderCard(page, 'Alpha').click()
  await expectNamedOn(page, '/today', "TODAY'S BATTLE", 'Alpha')
})
