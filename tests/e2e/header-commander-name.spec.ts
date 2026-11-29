import Database from 'better-sqlite3'
import { test, expect } from '@playwright/test'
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

function insertCommander(name: string): number {
  const info = db.prepare('INSERT INTO users (name) VALUES (?)').run(name)
  return Number(info.lastInsertRowid)
}

const NAME = '[data-id="header-commander-name"]'

test('name is server-rendered on every route with its own heading', async ({ page }) => {
  const id = insertCommander('Bruno')
  await loginAsUserId(page, id)

  const routes: { path: string; heading: string }[] = [
    { path: '/today', heading: "TODAY'S BATTLE" },
    { path: '/plan', heading: 'MY BATTLE PLAN' },
    { path: '/history', heading: 'WAR LOGS' },
    { path: '/progress', heading: 'FORCE PROGRESSION' },
  ]

  for (const route of routes) {
    await page.goto(route.path)
    await expect(page.getByRole('heading', { name: route.heading })).toBeVisible({ timeout: 10000 })
    const name = page.locator('#app-header ' + NAME)
    await expect(name).toBeVisible()
    await expect(name).toHaveText('Bruno')
  }
})

test('name is present in the server HTML with no client round-trip', async ({ page }) => {
  const id = insertCommander('Jean-Luc Picard')
  await loginAsUserId(page, id)

  const response = await page.request.get('/today')
  const html = await response.text()

  expect(html).toContain('data-id="header-commander-name"')
  expect(html).toContain('Jean-Luc Picard')
})

test('stored name reaches the header character for character', async ({ page }) => {
  const mixed = insertCommander('jean-luc PICARD')
  await loginAsUserId(page, mixed)
  await page.goto('/today')
  await expect(page.locator('#app-header ' + NAME)).toHaveText('jean-luc PICARD')

  const plain = insertCommander('Bruno')
  await loginAsUserId(page, plain)
  await page.goto('/today')
  await expect(page.locator('#app-header ' + NAME)).toHaveText('Bruno')
})

test('name and glyph are one control that lands on SELECT COMMANDER', async ({ page }) => {
  const id = insertCommander('Bruno')
  await loginAsUserId(page, id)
  await page.goto('/today')

  const link = page.locator('#header-account-link')
  await expect(link).toHaveCount(1)
  await expect(link).toHaveAttribute('href', '/')
  await expect(link.locator(NAME)).toHaveCount(1)

  await page.locator('#app-header ' + NAME).click()
  await expect(page.getByRole('heading', { name: 'SELECT COMMANDER' })).toBeVisible()

  await loginAsUserId(page, id)
  await page.goto('/today')
  await link.locator('span').last().click()
  await expect(page.getByRole('heading', { name: 'SELECT COMMANDER' })).toBeVisible()
})

test('switching commander replaces the name with no trace of the previous one', async ({ page }) => {
  const alpha = insertCommander('Alpha')
  const beta = insertCommander('Beta')

  await loginAsUserId(page, alpha)
  await page.goto('/today')
  await expect(page.locator('#app-header ' + NAME)).toHaveText('Alpha')

  await page.goto('/')
  await page.getByRole('button', { name: 'Beta' }).click()
  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toBeVisible({ timeout: 10000 })
  await expect(page.locator('#app-header ' + NAME)).toHaveText('Beta')
  await expect(page.locator('#app-header')).not.toContainText('Alpha')
})

test('an 80-character name truncates without growing or colliding with the row', async ({ page }) => {
  const longName = 'X'.repeat(80)
  const id = insertCommander(longName)
  await loginAsUserId(page, id)

  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/today')

    const name = page.locator('#app-header ' + NAME)
    await expect(name).toBeVisible()

    const metrics = await name.evaluate((el) => {
      const span = el as HTMLElement
      return {
        truncated: span.scrollWidth > span.clientWidth,
        overflow: getComputedStyle(span).textOverflow,
      }
    })
    expect(metrics.truncated).toBe(true)
    expect(metrics.overflow).toBe('ellipsis')

    await expect(page.locator('#app-header')).toHaveCSS('height', '56px')

    const nameBox = await name.boundingBox()
    const titleBox = await page.locator('#app-header h1').boundingBox()
    const navBox = await page.locator('#header-nav-btn').boundingBox()
    expect(nameBox).not.toBeNull()
    expect(titleBox).not.toBeNull()
    expect(navBox).not.toBeNull()

    const overlaps = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

    expect(overlaps(nameBox!, titleBox!)).toBe(false)
    expect(overlaps(nameBox!, navBox!)).toBe(false)

    const titleCenter = titleBox!.x + titleBox!.width / 2
    expect(Math.abs(titleCenter - width / 2)).toBeLessThanOrEqual(2)
  }
})

test('a cookie naming a deleted commander renders no name anywhere', async ({ page }) => {
  const id = insertCommander('Ghost')
  db.prepare('DELETE FROM users WHERE id = ?').run(id)
  await loginAsUserId(page, id)

  for (const path of ['/today', '/history']) {
    await page.goto(path)
    await expect(page.locator(NAME)).toHaveCount(0)
    await expect(page.locator('#app-header')).not.toContainText('Ghost')
  }
})

test('no name ever appears on SELECT COMMANDER', async ({ page }) => {
  const id = insertCommander('Bruno')
  await loginAsUserId(page, id)
  await page.goto('/')

  await expect(page.getByRole('heading', { name: 'SELECT COMMANDER' })).toBeVisible()
  await expect(page.locator(NAME)).toHaveCount(0)
  await expect(page.locator('#header-account-link')).toHaveCount(1)
})
