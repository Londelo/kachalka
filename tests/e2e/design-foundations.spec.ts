import { test, expect, type Locator, type Page } from '@playwright/test'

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
  const unselectedPill = page.locator('#progress-range-pills button.bg-surface').first()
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

// ─────────────────────────────────────────────────────────────────────────────
// Decision 6 — the border weight is a property of place, not of variant.
//
// The rule as the decision states it: a surface carries the heavier weight, and every control nested
// inside that surface — or inside a modal panel — carries a lighter one. Until now nothing read a
// border width off a screen, so the whole rule was enforced by a paragraph of prose in globals.css.
//
// These tests read the computed `border-top-width` the browser resolved, off the surface and off
// each control nested inside it, in the same run. Never a class name, never a source string, never
// the comment. The comparison is against the surface's own measured width rather than a pinned pair
// of literals, so the proof holds whichever mechanism the markup uses to pick a weight.
// ─────────────────────────────────────────────────────────────────────────────

interface NestedControl {
  readonly name: string
  readonly locator: Locator
}

// Several pieces put their `data-id` on an inner node while the border the rule governs sits on the
// element wrapping it — a TextField's frame around its input, a stat box around its three figures.
// The bordered element is therefore reached as the data-id node's parent.
function borderedParent(locator: Locator): Locator {
  return locator.locator('xpath=..')
}

// The date chip is a Badge, and no Badge call site passes the `id` the piece accepts, so the chip is
// reached by the shape of the label it renders — a three-letter day, a two-digit day, a three-letter
// month and a year — rather than by an identifier the frontend never gave it.
const DATE_CHIP_LABEL = /^\w{3}, \d{2} \w{3} \d{4}$/

function computedBorderTopWidth(locator: Locator): Promise<number> {
  return locator.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).borderTopWidth),
  )
}

async function expectEveryNestedControlLighterThan(
  surface: Locator,
  controls: readonly NestedControl[],
): Promise<void> {
  await expect(surface, 'the surface under test never rendered').toBeVisible()

  const surfaceWidth = await computedBorderTopWidth(surface)
  expect(
    surfaceWidth,
    'the surface under test carries no border of its own to be heavier than',
  ).toBeGreaterThan(0)

  for (const { name, locator } of controls) {
    await expect(locator, `${name} never rendered`).toBeVisible()
    await expect
      .poll(() => computedBorderTopWidth(locator), {
        message: `${name} kept the surface's border weight`,
      })
      .toBeLessThan(surfaceWidth)
  }
}

test('/today — every control inside the exercise card computes a lighter border than the card', async ({
  page,
}) => {
  const exerciseId = seedExerciseScheduledToday(
    'Bench Press',
    jsDayToAppIndex(new Date().getDay()),
  )

  await openScreen(page, 'WORKOUT')

  const card = page.locator(`[data-id="exercise-card-${exerciseId}"]`)
  await expect(card).toBeVisible()

  // The card opens on one blank set row, so the row's fields and its remove button are already on
  // screen beside the ADD A SET button.
  await expect(page.locator(`[data-id^="set-weight-${exerciseId}-"]`)).toBeVisible()

  // A weight typed with the reps left blank is the one refusal the card owns on its own: the draft
  // is saveable but incomplete, so the debounce lands and the card renders its ErrorState.
  await page.locator(`[data-id^="set-weight-${exerciseId}-"]`).fill('135')

  const errorBanner = page.locator(`[data-id="card-error-${exerciseId}"]`)
  await expect(errorBanner).toBeVisible()

  await expectEveryNestedControlLighterThan(card, [
    { name: 'the ADD A SET button', locator: page.locator(`[data-id="add-set-${exerciseId}"]`) },
    {
      name: 'the SET field',
      locator: borderedParent(page.locator(`[data-id^="set-count-${exerciseId}-"]`)),
    },
    {
      name: 'the LB field',
      locator: borderedParent(page.locator(`[data-id^="set-weight-${exerciseId}-"]`)),
    },
    {
      name: 'the REPS field',
      locator: borderedParent(page.locator(`[data-id^="set-reps-${exerciseId}-"]`)),
    },
    {
      name: 'the remove-set button',
      locator: page.locator(`[data-id^="remove-set-${exerciseId}-"]`),
    },
    { name: 'the card error banner', locator: errorBanner },
  ])
})

test('/history — the session card nests its row, its date chip and its three stat boxes lighter than itself', async ({
  page,
}) => {
  const bench = seedExerciseScheduledToday('Bench Press', jsDayToAppIndex(new Date().getDay()))
  const date = todayISO()
  seedSession(bench, date, [{ weight: 135, reps: 5 }])

  await openScreen(page, 'HISTORY')
  await expect(page.locator('#history-page')).toBeVisible()

  const card = page.locator(`#history-date-${date}`).locator(':scope > div')
  await expect(card).toBeVisible()

  await expectEveryNestedControlLighterThan(card, [
    { name: 'the exercise row', locator: page.locator('[id^="history-exercise-btn-"]') },
    { name: 'the date chip', locator: borderedParent(card.getByText(DATE_CHIP_LABEL)) },
    {
      name: 'the VOLUME stat box',
      locator: borderedParent(page.locator('[data-id="history-total-volume"]')),
    },
    {
      name: 'the SETS stat box',
      locator: borderedParent(page.locator('[data-id="history-total-sets"]')),
    },
    {
      name: 'the REPS stat box',
      locator: borderedParent(page.locator('[data-id="history-total-reps"]')),
    },
  ])
})

test('/history — the set detail modal panel nests its CLOSE button and its date chip lighter than itself', async ({
  page,
}) => {
  const bench = seedExerciseScheduledToday('Bench Press', jsDayToAppIndex(new Date().getDay()))
  const date = todayISO()
  seedSession(bench, date, [{ weight: 135, reps: 5 }])

  await openScreen(page, 'HISTORY')
  await expect(page.locator('#history-page')).toBeVisible()

  await page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Bench Press' }).click()

  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()

  const panel = modal.locator(':scope > div')

  await expectEveryNestedControlLighterThan(panel, [
    { name: 'the CLOSE button', locator: panel.getByRole('button', { name: 'CLOSE' }) },
    { name: 'the date chip', locator: borderedParent(panel.getByText(DATE_CHIP_LABEL)) },
  ])
})

test('/plan — the assignment card nests its remove button lighter than itself', async ({ page }) => {
  seedExerciseScheduledToday('Bench Press', jsDayToAppIndex(new Date().getDay()))

  await openScreen(page, 'PLAN')
  await expect(page.locator('#plan-page')).toBeVisible()

  // The card wrapper holds an accent bar beside the Surface; the Surface is the one carrying the
  // exercise name.
  const card = page.locator('[id^="assignment-card-"] > div').filter({ hasText: 'Bench Press' })
  await expect(card).toHaveCount(1)

  await expectEveryNestedControlLighterThan(card, [
    { name: 'the remove button', locator: card.getByRole('button', { name: 'close' }) },
  ])
})

test('/plan — the assign modal panel nests its controls lighter than itself', async ({ page }) => {
  // An exercise with no routine row is the one the modal can offer: with none available the page
  // opens the modal in its create-new mode instead of the assign mode this proof is about.
  db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, ?)').run('Deadlift', BRUNO)

  await openScreen(page, 'PLAN')
  await expect(page.locator('#plan-page')).toBeVisible()

  await page.getByRole('button', { name: 'ADD EXERCISE' }).click()

  const panel = page.locator('#add-existing-exercise-modal')
  await expect(panel).toBeVisible()

  await expectEveryNestedControlLighterThan(panel, [
    {
      name: 'the new-exercise icon button',
      locator: panel.getByRole('button', { name: 'Create new exercise' }),
    },
    { name: 'the exercise select', locator: panel.getByRole('combobox') },
    { name: 'the ASSIGN button', locator: panel.getByRole('button', { name: 'ASSIGN' }) },
    { name: 'the CANCEL button', locator: panel.getByRole('button', { name: 'CANCEL' }) },
  ])
})