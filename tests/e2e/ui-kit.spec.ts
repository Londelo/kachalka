import Database from 'better-sqlite3'
import { test, expect, type Page } from '@playwright/test'
import { wipeE2eData } from '../harness/e2e-database'
import { loginAsUserId } from './helpers'

const db = new Database('data/kachalka.db')
db.pragma('foreign_keys = ON')

test.beforeEach(() => {
  wipeE2eData(db)
  db.exec('DELETE FROM sqlite_sequence')
})

function insertCommander(name: string): number {
  const info = db.prepare('INSERT INTO users (name) VALUES (?)').run(name)
  return Number(info.lastInsertRowid)
}

async function openHarness(page: Page): Promise<void> {
  const id = insertCommander('Bruno')
  await loginAsUserId(page, id)
  await page.goto('/kit-harness')
  await expect(page.locator('#kit-surface-slot')).toBeVisible({ timeout: 10000 })
}

const PIECE_ROOTS: { name: string; selector: string }[] = [
  { name: 'Surface', selector: '#kit-surface-slot > div' },
  { name: 'Button', selector: '#kit-button' },
  { name: 'TextField', selector: '#kit-text-field' },
  { name: 'SelectField', selector: '#kit-select' },
  { name: 'Badge', selector: '#kit-badge' },
  { name: 'EmptyState', selector: '#kit-empty-state' },
  { name: 'ErrorState', selector: '#kit-error-state' },
  { name: 'SetRow', selector: '#kit-set-row' },
]

test('every piece renders at its stable id', async ({ page }) => {
  await openHarness(page)

  for (const { name, selector } of PIECE_ROOTS) {
    await expect(page.locator(selector), name).toBeVisible()
  }

  await page.locator('#kit-open-labelled').click()
  await expect(page.locator('#kit-modal-labelled')).toBeVisible()
  await page.locator('#kit-modal-labelled').click({ position: { x: 640, y: 690 } })
  await expect(page.locator('#kit-modal-labelled')).toHaveCount(0)
  await page.locator('#kit-open-plain').click()
  await expect(page.locator('#kit-modal-plain')).toBeVisible()
})

test('every piece root computes zero border-radius', async ({ page }) => {
  await openHarness(page)

  for (const { name, selector } of PIECE_ROOTS) {
    await expect(page.locator(selector), name).toHaveCSS('border-radius', '0px')
  }

  await page.locator('#kit-open-labelled').click()
  await expect(page.locator('#kit-modal-labelled')).toHaveCSS('border-radius', '0px')
})

test('the backdrop closes the modal and the panel does not, even on a non-focusable child', async ({ page }) => {
  await openHarness(page)
  await page.locator('#kit-open-labelled').click()
  const modal = page.locator('#kit-modal-labelled')
  await expect(modal).toBeVisible()

  await page.locator('#kit-modal-inner-button').click()
  await expect(modal).toBeVisible()

  await page.locator('#kit-modal-static-text').click()
  await expect(modal).toBeVisible()

  await modal.click({ position: { x: 640, y: 690 } })
  await expect(modal).toHaveCount(0)
})

test('the dialog roles appear only where a label is passed', async ({ page }) => {
  await openHarness(page)

  await page.locator('#kit-open-labelled').click()
  const labelled = page.locator('#kit-modal-labelled')
  await expect(labelled).toHaveAttribute('role', 'dialog')
  await expect(labelled).toHaveAttribute('aria-modal', 'true')
  await expect(labelled).toHaveAttribute('aria-label', 'Harness Modal')

  await labelled.click({ position: { x: 640, y: 690 } })
  await expect(labelled).toHaveCount(0)
  await page.locator('#kit-open-plain').click()
  const plain = page.locator('#kit-modal-plain')
  await expect(plain).toBeVisible()
  await expect(plain).not.toHaveAttribute('role')
  await expect(plain).not.toHaveAttribute('aria-modal')
  await expect(plain).not.toHaveAttribute('aria-label')
})

test('the modal composes: children render inside the panel and the panel takes the caller geometry', async ({ page }) => {
  await openHarness(page)
  await page.locator('#kit-open-labelled').click()
  const panel = page.locator('#kit-modal-labelled > div')

  await expect(panel).toContainText('Panel content')
  await expect(panel.locator('#kit-modal-inner-button')).toHaveCount(1)
  await expect(panel.locator('#kit-modal-static-text')).toHaveCount(1)

  const box = await panel.boundingBox()
  expect(box).not.toBeNull()
  expect(Math.abs(box!.width - 448)).toBeLessThanOrEqual(1)
})

test('the panel scrolls when the caller gives it a max height and tall content', async ({ page }) => {
  await openHarness(page)
  await page.locator('#kit-open-labelled').click()
  const panel = page.locator('#kit-modal-labelled > div')
  await expect(panel).toBeVisible()

  await expect(panel).toHaveCSS('overflow-y', 'auto')
  const metrics = await panel.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }))
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight)
})

test('SetRow picks its half by one prop: boxed when editable, underlined when not', async ({ page }) => {
  await openHarness(page)

  const boxedFields = page.locator('#kit-set-row > div').filter({ has: page.locator('input') })
  await expect(boxedFields).toHaveCount(3)
  const boxed = boxedFields.first()
  await expect(boxed).toHaveCSS('border-top-width', '4px')
  await expect(boxed).toHaveCSS('border-right-width', '4px')
  await expect(boxed).toHaveCSS('border-bottom-width', '4px')
  await expect(boxed).toHaveCSS('border-left-width', '4px')
  const restShadow = await boxed.evaluate((el) => getComputedStyle(el).boxShadow)
  expect(restShadow).not.toBe('none')

  await page.locator('#kit-toggle-editable').click()
  await expect(page.locator('#kit-set-row input')).toHaveCount(0)

  const cells = page.locator('#kit-set-row > div')
  await expect(cells).toHaveCount(3)
  const cell = cells.first()
  await expect(cell).toHaveCSS('border-bottom-width', '4px')
  await expect(cell).toHaveCSS('border-top-width', '0px')
  await expect(cell).toHaveCSS('border-left-width', '0px')
  await expect(cell).toHaveCSS('border-right-width', '0px')
  await expect(cell).toHaveCSS('box-shadow', 'none')
})

test('a disabled button shows its half opacity and refuses a real click', async ({ page }) => {
  await openHarness(page)

  const button = page.locator('#kit-disabled-button')
  await expect(button).toBeDisabled()
  await expect(button).toHaveCSS('opacity', '0.5')

  await button.click({ force: true })
  await expect(page.locator('#kit-disabled-clicks')).toHaveText('0')
})

test('the TextField box drops its shadow while its input holds focus', async ({ page }) => {
  await openHarness(page)

  const box = page.locator('#kit-text-field')
  const restShadow = await box.evaluate((el) => getComputedStyle(el).boxShadow)
  expect(restShadow).not.toBe('none')

  await page.locator('#kit-text-field input').focus()
  await expect(box).toHaveCSS('box-shadow', 'none')
})

test('SelectField reports the choice, not the event', async ({ page }) => {
  await openHarness(page)
  await expect(page.locator('#kit-select-readout')).toHaveText('session')

  await page.locator('#kit-select select').selectOption('week')
  await expect(page.locator('#kit-select-readout')).toHaveText('week')
})

test('ErrorState is announced as an alert', async ({ page }) => {
  await openHarness(page)
  await expect(page.locator('#kit-error-state')).toHaveAttribute('role', 'alert')
})

test('the modal attaches no keyboard behaviour and moves no focus on open', async ({ page }) => {
  await openHarness(page)
  await page.locator('#kit-open-labelled').click()
  const modal = page.locator('#kit-modal-labelled')
  await expect(modal).toBeVisible()

  const focusedId = await page.evaluate(() => document.activeElement?.id ?? '')
  expect(focusedId).toBe('kit-open-labelled')

  await page.keyboard.press('Escape')
  await expect(modal).toBeVisible()
})