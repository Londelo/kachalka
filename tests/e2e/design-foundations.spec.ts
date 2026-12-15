import { test, expect, type Page } from '@playwright/test'

import { jsDayToAppIndex } from '@/shared/utils/date'

import { ensureSchema, openE2eDatabase, wipeE2eData } from '../harness/e2e-database'
import { getE2eBaseUrl } from './e2e-config'
import { loginAsBruno, travelTo, type DrawerTab } from './helpers'

// ─────────────────────────────────────────────────────────────────────────────
// The composition proof for the design foundations.
//
// Three tickets in this line pruned the palette, moved every shadow reader onto `neo-shadow`, and
// retired the duplicate small-shadow class. None of that can fail an existing test: a class renamed
// to a name nothing defines leaves the element flat with no error, no console warning and no
// failing assertion. The app renders, the suite passes, and a shadow is simply gone.
//
// So this file reads the one thing the rename cannot fake — the computed `box-shadow` the browser
// actually resolves — plus the transform the one press class defines. Nothing else. No screen's own
// behaviour is re-proved here: saving a workout, assigning an exercise, filtering the chart and
// deleting a history entry each belong to their own feature's suite.
//
// The source-side invariants (the palette is read, the retired class is gone, no hand-rolled shadow
// literal, one press class, the border-weight rule stated) live in
// tests/unit/harness/design-foundations.spec.ts. This file is the other half: that the classes the
// source names still reach the screen.
// ─────────────────────────────────────────────────────────────────────────────

const BASE_URL = getE2eBaseUrl()
const BRUNO = 1

// The computed strings globals.css resolves to, observed in Chromium on this branch. globals.css
// writes the colour as rgba(..., 1); Chromium serialises a fully opaque colour back as rgb(...), so
// that is the literal pinned here. Pinned rather than derived, so a class that stops being defined
// fails here instead of quietly matching a looser pattern.
const SHADOW_4PX = 'rgb(27, 29, 14) 4px 4px 0px 0px'
const SHADOW_8PX = 'rgb(27, 29, 14) 8px 8px 0px 0px'
const SHADOW_ZEROED = 'rgb(27, 29, 14) 0px 0px 0px 0px'
const PRESS_TRAVEL = 'matrix(1, 0, 0, 1, 2, 2)'
const AT_REST = 'none'

const db = openE2eDatabase()
ensureSchema(db, process.cwd())

wipeE2eData(db)
db.exec('DELETE FROM sqlite_sequence')

type StoredLine = { readonly weight: number; readonly reps: number }

function seedUser(): void {
  db.prepare('INSERT OR REPLACE INTO users (id, name, is_active) VALUES (?, ?, ?)').run(
    BRUNO,
    'Bruno',
    1,
  )
}

function seedExerciseScheduledToday(name: string, weekday: number): number {
  const exerciseId = Number(
    db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, ?)').run(name, BRUNO)
      .lastInsertRowid,
  )
  db.prepare(
    'INSERT INTO user_routines (user_id, exercise_id, day_of_week) VALUES (?, ?, ?)',
  ).run(BRUNO, exerciseId, weekday)
  return exerciseId
}

// Stored the way repo create() stores it: stringify the lines, then let the json-mode text column
// stringify once more, so the read path parses exactly once as it does in production.
function seedSession(exerciseId: number, date: string, lines: readonly StoredLine[]): void {
  const stamp = Math.floor(Date.now() / 1000)
  db.prepare(
    'INSERT INTO workout_logs (user_id, exercise_id, date, sets, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(BRUNO, exerciseId, date, JSON.stringify(JSON.stringify(lines)), stamp, stamp)
}

function todayISO(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

// Narrower than wipeE2eData: this spec owns one commander. cleared_days must go before users — its
// foreign key is ON DELETE no action, so a surviving marker refuses the delete.
function cleanupBruno(): void {
  for (const table of ['workout_logs', 'user_routines', 'exercises', 'cleared_days']) {
    db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(BRUNO)
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(BRUNO)
  db.exec('DELETE FROM sqlite_sequence')
}

test.beforeEach(() => {
  ensureSchema(db, process.cwd())
  seedUser()
})

test.afterEach(() => {
  cleanupBruno()
})

// One landing, then the app's own navigation. page.goto() discards the client tree and re-runs the
// layout, so a shadow read after a goto proves nothing about the screen a person arrives at by
// clicking through the drawer.
async function openScreen(page: Page, tab: DrawerTab): Promise<void> {
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/today`)
  await expect(page.locator('#header-nav-btn')).toBeVisible()

  if (tab !== 'WORKOUT') {
    await travelTo(page, tab)
  }
}

test('/today — the clear button still computes the standard four-pixel shadow', async ({ page }) => {
  seedExerciseScheduledToday('Bench Press', jsDayToAppIndex(new Date().getDay()))

  await openScreen(page, 'WORKOUT')

  const button = page.locator('#clear-today-button')
  await expect(button).toBeVisible()
  await expect(button).toHaveCSS('box-shadow', SHADOW_4PX)
})

test('/today — holding a neo-shadow active-press control drops its offset and translates it', async ({
  page,
}) => {
  seedExerciseScheduledToday('Bench Press', jsDayToAppIndex(new Date().getDay()))

  await openScreen(page, 'WORKOUT')

  const button = page.locator('#clear-today-button')
  await expect(button).toBeVisible()
  await expect(button).toHaveCSS('box-shadow', SHADOW_4PX)

  await button.hover()
  await page.mouse.down()

  await expect(button, 'the held control kept its offset').toHaveCSS('box-shadow', SHADOW_ZEROED)
  await expect(button, 'the held control did not travel').toHaveCSS('transform', PRESS_TRAVEL)

  await page.mouse.up()

  await expect(button, 'the released control did not regain its shadow').toHaveCSS(
    'box-shadow',
    SHADOW_4PX,
  )
  await expect(button, 'the released control is still translated').toHaveCSS('transform', AT_REST)
})

test('/plan — the selected day pill computes four pixels, not the two it carried before', async ({
  page,
}) => {
  await openScreen(page, 'PLAN')

  const selector = page.locator('#plan-day-selector')
  await expect(selector).toBeVisible()

  const selectedPill = selector.locator('button.bg-primary')
  await expect(selectedPill).toHaveCount(1)
  await expect(selectedPill).toHaveCSS('box-shadow', SHADOW_4PX)
})

test('/history — the set detail modal panel computes eight pixels and its date chip four', async ({
  page,
}) => {
  const bench = seedExerciseScheduledToday('Bench Press', jsDayToAppIndex(new Date().getDay()))
  seedSession(bench, todayISO(), [{ weight: 135, reps: 5 }])

  await openScreen(page, 'HISTORY')
  await expect(page.locator('#history-page')).toBeVisible()

  await page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Bench Press' }).click()

  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()

  await expect(modal.locator(':scope > div')).toHaveCSS('box-shadow', SHADOW_8PX)
  await expect(modal.locator('.neo-shadow.inline-block')).toHaveCSS('box-shadow', SHADOW_4PX)
})

test('/progress — the exercise select and an unselected range pill both compute four pixels', async ({
  page,
}) => {
  await openScreen(page, 'PROGRESS')
  await expect(page.locator('#progress-page')).toBeVisible()

  const selector = page.locator('#progress-exercise-selector select')
  await expect(selector).toBeVisible()
  await expect(selector).toHaveCSS('box-shadow', SHADOW_4PX)

  // 6M is the range the page opens on, so the pills left of it are the unselected ones.
  const unselectedPill = page.locator('#progress-range-pills button.bg-background').first()
  await expect(unselectedPill).toBeVisible()
  await expect(unselectedPill).toHaveCSS('box-shadow', SHADOW_4PX)
})

test('/progress — the empty state computes four pixels', async ({ page }) => {
  await openScreen(page, 'PROGRESS')

  const empty = page.locator('#progress-empty')
  await expect(empty).toBeVisible()
  await expect(empty).toHaveCSS('box-shadow', SHADOW_4PX)
})

test('/progress — the bar modal panel computes eight pixels and its date chip four', async ({
  page,
}) => {
  const bench = seedExerciseScheduledToday('Bench Press', jsDayToAppIndex(new Date().getDay()))
  seedSession(bench, todayISO(), [{ weight: 135, reps: 5 }])

  await openScreen(page, 'PROGRESS')

  const chart = page.locator('#progress-bar-chart')
  await expect(chart).toBeVisible({ timeout: 15_000 })
  await chart.locator('.recharts-bar-rectangle').first().click()

  const modal = page.locator('#progress-detail-modal')
  await expect(modal).toBeVisible()

  await expect(modal.locator(':scope > div')).toHaveCSS('box-shadow', SHADOW_8PX)
  await expect(modal.locator('.neo-shadow.inline-block')).toHaveCSS('box-shadow', SHADOW_4PX)
})