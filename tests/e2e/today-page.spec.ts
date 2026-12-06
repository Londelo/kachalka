import { test, expect } from '@playwright/test'

import { jsDayToAppIndex } from '@/shared/utils/date'

import { ensureSchema, openE2eDatabase, wipeE2eData } from '../harness/e2e-database'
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
// The calendar day is read straight off Intl rather than by importing the app's own
// formatter, so this spec can accuse the page of stamping the wrong clock without
// being judged by that clock.
const MACHINE_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

function dateInZone(timeZone: string, instant: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant)

  const read = (kind: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === kind)?.value ?? ''

  const year = read('year')
  const month = read('month')
  const day = read('day')
  if (year.length !== 4 || month.length !== 2 || day.length !== 2) {
    throw new Error(`Intl gave a malformed calendar day for ${timeZone}: ${year}-${month}-${day}`)
  }

  return `${year}-${month}-${day}`
}

function todayBrowserLocalDate(): string {
  return dateInZone(MACHINE_ZONE)
}

function appDayIndex(): number {
  const [year, month, day] = todayBrowserLocalDate().split('-').map(Number)
  return jsDayToAppIndex(new Date(Date.UTC(year, month - 1, day)).getUTCDay())
}

function seedExerciseScheduledToday(name: string): number {
  const exerciseId = Number(
    db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, 1)').run(name).lastInsertRowid,
  )
  db.prepare(
    'INSERT INTO user_routines (user_id, exercise_id, day_of_week) VALUES (1, ?, ?)',
  ).run(exerciseId, appDayIndex())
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
