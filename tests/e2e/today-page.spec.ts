import { test, expect } from '@playwright/test'

import { ensureSchema, openE2eDatabase, wipeE2eData } from '../harness/e2e-database'
import { appDayIndexInZone, dateInZone } from './e2e-clock.helpers'
import { getE2eBaseUrl } from './e2e-config'
import { loginAsBruno } from './helpers'

const BASE_URL = getE2eBaseUrl()

const db = openE2eDatabase()
ensureSchema(db, process.cwd())

// The save this journey proves is stamped with the BROWSER's local calendar day —
// src/app/today/page.tsx:506 passes getTodayLocalDate() to logWorkoutAction, and
// getTodayLocalDate() reads getFullYear/getMonth/getDate. This spec sets no
// timezoneId, so the browser lives in the machine's zone and the workout_logs row
// the debounced save writes is keyed by that zone's calendar day.
//
// This file used to read the UTC day. At this machine's UTC-5 offset the two days
// differ for five hours of every day (19:00–23:59 local), so during that window the
// old read queried a date the page never writes and loggedSetsToday returned null —
// the exact "Received: null" the tier filed as a cold-start flake. It is not a
// flake: it is deterministic inside that window and impossible outside it.
//
// MACHINE_ZONE is passed to both clock helpers explicitly rather than left to a
// default: it is the zone this spec has no timezoneId for, and the day it seeds the
// routine on has to agree with the day the page stamps.
const MACHINE_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

function todayBrowserLocalDate(): string {
  return dateInZone(MACHINE_ZONE)
}

function seedExerciseScheduledToday(name: string): number {
  const exerciseId = Number(
    db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, 1)').run(name).lastInsertRowid,
  )
  db.prepare(
    'INSERT INTO user_routines (user_id, exercise_id, day_of_week) VALUES (1, ?, ?)',
  ).run(exerciseId, appDayIndexInZone(MACHINE_ZONE))
  return exerciseId
}

function storedDatesFor(exerciseId: number): string[] {
  const rows = db
    .prepare('SELECT date FROM workout_logs WHERE user_id = 1 AND exercise_id = ?')
    .all(exerciseId) as { date: string }[]
  return rows.map((row) => row.date)
}

function readStoredSets(exerciseId: number): unknown {
  const row = db
    .prepare('SELECT sets FROM workout_logs WHERE user_id = 1 AND exercise_id = ? AND date = ?')
    .get(exerciseId, todayBrowserLocalDate()) as { sets: unknown } | undefined

  if (row === undefined) return null

  let value = row.sets
  for (let depth = 0; depth < 3 && typeof value === 'string'; depth += 1) {
    value = JSON.parse(value)
  }
  return value
}

function loggedSetsToday(exerciseId: number): { reps: number; weight: number }[] | null {
  const value = readStoredSets(exerciseId)
  if (value === null) return null

  if (!Array.isArray(value)) {
    throw new Error(
      `workout_logs.sets for exercise ${exerciseId} on ${todayBrowserLocalDate()} is not an array: ` +
        `typeof ${typeof value} / value ${JSON.stringify(value)}`,
    )
  }

  return (value as { reps: number; weight: number }[]).map((set) => ({
    reps: set.reps,
    weight: set.weight,
  }))
}

test.beforeEach(() => {
  ensureSchema(db, process.cwd())
  wipeE2eData(db)
  db.exec('DELETE FROM sqlite_sequence')
  db.prepare('INSERT OR REPLACE INTO users (id, name, is_active) VALUES (1, ?, ?)').run('Bruno', 1)
})

test('a typed set is persisted by the debounced save and comes back on the screen inside the configured window', async ({
  page,
}, testInfo) => {
  const exerciseId = seedExerciseScheduledToday('Debounce Probe')

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/today`)

  const card = page.locator(`[data-id="exercise-card-${exerciseId}"]`)
  await expect(card).toBeVisible()
  await expect(card.getByRole('heading', { name: 'Debounce Probe' })).toBeVisible()

  const weightInput = card.getByLabel('Weight in pounds for Debounce Probe')
  const repsInput = card.getByLabel('Reps for Debounce Probe')
  const countInput = card.getByLabel('Set count for Debounce Probe')

  const startedAt = Date.now()
  await weightInput.fill('135')
  await repsInput.fill('5')
  await countInput.fill('1')

  try {
    await expect
      .poll(() => loggedSetsToday(exerciseId), {
        message:
          `the debounced save never reached workout_logs for exercise ${exerciseId} on ` +
          `${todayBrowserLocalDate()} — the browser's local day, the clock ` +
          `src/app/today/page.tsx:506 stamps (the UTC day right now is ` +
          `${dateInZone('UTC')}). A row under the neighbouring date means the page and ` +
          `this read disagree on the clock, not that the save failed.`,
      })
      .toEqual([{ reps: 5, weight: 135 }])
  } catch (e) {
    await testInfo.attach('workout_logs dates stored for this exercise', {
      body: JSON.stringify(
        { queried: todayBrowserLocalDate(), stored: storedDatesFor(exerciseId) },
        null,
        2,
      ),
      contentType: 'application/json',
    })
    throw e
  }

  const settledInMs = Date.now() - startedAt
  expect(settledInMs).toBeGreaterThan(0)
  expect(settledInMs).toBeLessThan(testInfo.timeout)

  await page.reload()

  await expect(card).toBeVisible()
  await expect(weightInput).toHaveValue('135')
  await expect(repsInput).toHaveValue('5')
})

// ── the keyboard path ────────────────────────────────────────────────────────
//
// Every control the screen puts forward must be reachable by Tab and must show
// its focus treatment when it arrives: the buttons carry the focus-visible ring
// (computed outline), the set-row fields carry the TextField piece's treatment —
// the box drops its shadow while the input holds focus, the same treatment the
// kit's own spec proves on the piece.
//
// The sweep runs from the top of the page and stops at CLEAR TODAY: the drawer
// sits after the page in the DOM and belongs to the shell, not to this screen.
// The focus assertion is scoped to the screen's own controls — the header's menu
// button and the drawer links carry no focus treatment of their own, and the
// header and the drawer are the shell's markup, reported on the ticket rather
// than asserted here against a file this feature does not own.

// The screen's own controls, named from the data-id the page and the pieces put
// on them. The set fields' ids carry the exercise and the row's draft id after
// the field name, so the name is the prefix the id starts with — not its first
// dash-separated segment, which would collapse all three fields to 'set'.
const SCREEN_CONTROL_PREFIXES = [
  'set-count',
  'set-weight',
  'set-reps',
  'remove-set',
  'add-set',
] as const

function screenControlName(dataId: string | null): string | null {
  if (dataId === null) return null
  if (dataId === 'clear-today-button') return 'clear'
  for (const prefix of SCREEN_CONTROL_PREFIXES) {
    if (dataId.startsWith(`${prefix}-`)) return prefix
  }
  return null
}

const isScreenControl = (stop: { dataId: string | null }): boolean =>
  screenControlName(stop.dataId) !== null

test('tabbing the populated day reaches every control in order and each shows its focus treatment', async ({
  page,
}) => {
  const exerciseId = seedExerciseScheduledToday('Keyboard Sweep')

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/today`)
  await expect(page.locator(`[data-id="exercise-card-${exerciseId}"]`)).toBeVisible()

  interface Stop {
    tag: string
    dataId: string | null
    focusShown: boolean
  }

  const stops: Stop[] = []
  let reachedClear = false

  for (let press = 0; press < 12 && !reachedClear; press += 1) {
    await page.keyboard.press('Tab')

    const stop = await page.evaluate((): Stop | null => {
      const el = document.activeElement
      if (!(el instanceof HTMLElement)) return null

      const style = getComputedStyle(el)
      let focusShown: boolean
      if (el instanceof HTMLInputElement) {
        // The field's own outline is suppressed by design; the visible treatment
        // is the box around it dropping its shadow while the input holds focus.
        const box = el.parentElement
        focusShown = box !== null && getComputedStyle(box).boxShadow === 'none'
      } else {
        focusShown =
          style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) >= 2
      }

      return {
        tag: el.tagName,
        dataId: el.getAttribute('data-id'),
        focusShown,
      }
    })

    expect(stop, 'Tab landed on nothing focusable').not.toBeNull()
    stops.push(stop as Stop)

    if (stop?.dataId === 'clear-today-button') reachedClear = true
  }

  expect(reachedClear, 'Tab never reached CLEAR TODAY within 12 presses').toBe(true)

  // The run from the screen's first control to CLEAR TODAY: every stop in it is
  // the screen's own, and every one of them must show its focus treatment.
  const firstScreenStop = stops.findIndex(isScreenControl)
  expect(firstScreenStop, 'no control on the screen was ever reached by Tab').toBeGreaterThanOrEqual(0)

  const unfocused = stops
    .slice(firstScreenStop)
    .filter((stop) => !stop.focusShown)
    .map((stop) => stop.dataId ?? stop.tag)
  expect(
    unfocused,
    'a control on the screen was reached that shows no focus treatment',
  ).toEqual([])

  const namedSequence = stops
    .map((stop) => screenControlName(stop.dataId))
    .filter((name): name is string => name !== null)

  expect(
    namedSequence,
    'the screen’s own controls did not come forward in the order a hand meets them: ' +
      'SET, LB, REPS, the row’s remove control, ADD A SET, then CLEAR TODAY',
  ).toEqual(['set-count', 'set-weight', 'set-reps', 'remove-set', 'add-set', 'clear'])
})
