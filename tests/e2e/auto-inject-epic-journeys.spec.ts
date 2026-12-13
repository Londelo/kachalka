import { test, expect, type Locator, type Page } from '@playwright/test'

import { jsDayToAppIndex } from '@/shared/utils/date'

import { ensureSchema, openE2eDatabase, wipeE2eData } from '../harness/e2e-database'
import { getE2eBaseUrl } from './e2e-config'
import { loginAsBruno, travelTo } from './helpers'

// ─────────────────────────────────────────────────────────────────────────────
// The epic's own journeys: the assembled app, not one feature's pieces.
//
// The feature tier already proved, in the browser, everything that stays inside
// one feature:
//   tests/e2e/today-same-weekday-copy.spec.ts — the copy lands and persists
//     across reload, drawer round trip and fresh context; an already-logged day
//     is never touched; a never-logged exercise comes up blank; no past-session
//     control survives; a copied session is a real session in War Logs and
//     Force Progression.
//   tests/e2e/clear-today.spec.ts — CLEAR TODAY empties the day, the day stays
//     cleared across navigation and reload, a hand-logged set ends the cleared
//     day, and the failure surface.
// Those are the ticket's journeys 4, 5 and 6, and the legs of journeys 1 and 3
// that never leave one feature; re-proving them here is the duplication the
// ticket forbids.
//
// What is left is what only the assembled app can show, and it is all here:
//   1. copy → edit → the source stays byte-identical, and War Logs and Force
//      Progression count the EDITED session (journey 1's edit leg).
//   2. a partial previous week fills from different weeks, each exercise
//      finding its own source (journey 2).
//   3. the day the copy filled, cleared, left and re-entered, then logged by
//      hand — the copy/clear tension the epic gate named (journey 3).
//
// Nothing is mocked. The page, the server actions, the use cases and the SQLite
// repositories are the subject, over a real HTTP round trip on a real clock.
// ─────────────────────────────────────────────────────────────────────────────

const BASE_URL = getE2eBaseUrl()
const USER_ID = 1

const db = openE2eDatabase()
ensureSchema(db, process.cwd())

// One local instant per test, every day stepped off it by the calendar field —
// the same clock the page and the copy use (getTodayLocalDate + local weekday),
// so a DST transition can never seed a source six or eight days off.
type Clock = {
  readonly today: string
  readonly weekday: number
  readonly daysBack: (days: number) => string
  readonly sameWeekday: (weeksBack: number) => string
}

function readClock(): Clock {
  const base = new Date()

  const dayOf = (daysBack: number): string => {
    const stepped = new Date(base)
    stepped.setDate(stepped.getDate() - daysBack)
    const month = String(stepped.getMonth() + 1).padStart(2, '0')
    const day = String(stepped.getDate()).padStart(2, '0')
    return `${stepped.getFullYear()}-${month}-${day}`
  }

  return {
    today: dayOf(0),
    weekday: jsDayToAppIndex(base.getDay()),
    daysBack: dayOf,
    sameWeekday: (weeksBack: number) => dayOf(7 * weeksBack),
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Seeding and reading the real database
// ─────────────────────────────────────────────────────────────────────────────

type StoredLine = {
  readonly weight: number
  readonly reps: number
  readonly count?: number
  readonly id?: string
}

function seedExerciseScheduledToday(name: string, weekday: number): number {
  const exerciseId = Number(
    db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, ?)').run(name, USER_ID)
      .lastInsertRowid,
  )
  db.prepare(
    'INSERT INTO user_routines (user_id, exercise_id, day_of_week) VALUES (?, ?, ?)',
  ).run(USER_ID, exerciseId, weekday)
  return exerciseId
}

// Stored the way repo create() stores it: stringify the lines, then let the
// json-mode text column stringify once more, so the read path parses exactly
// once as it does in production. Returns the exact bytes written, so a journey
// can accuse the copy or the edit of touching them.
function seedSession(exerciseId: number, date: string, lines: readonly StoredLine[]): string {
  const encoded = JSON.stringify(JSON.stringify(lines))
  const stamp = Math.floor(Date.now() / 1000)
  db.prepare(
    'INSERT INTO workout_logs (user_id, exercise_id, date, sets, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(USER_ID, exerciseId, date, encoded, stamp, stamp)
  return encoded
}

function rowsOf(exerciseId: number, date: string): { id: number; sets: unknown }[] {
  return db
    .prepare(
      'SELECT id, sets FROM workout_logs WHERE user_id = ? AND exercise_id = ? AND date = ? ORDER BY id',
    )
    .all(USER_ID, exerciseId, date) as { id: number; sets: unknown }[]
}

function decode(raw: unknown): StoredLine[] {
  const once = typeof raw === 'string' ? JSON.parse(raw) : raw
  const twice = typeof once === 'string' ? JSON.parse(once) : once
  if (!Array.isArray(twice)) {
    throw new Error(
      `workout_logs.sets is not an array: typeof ${typeof raw} / ${JSON.stringify(raw)}`,
    )
  }
  return twice as StoredLine[]
}

function storedFigures(exerciseId: number, date: string): StoredLine[] | null {
  const rows = rowsOf(exerciseId, date)
  if (rows.length === 0) return null
  return decode(rows[0].sets).map((line) => ({
    weight: line.weight,
    reps: line.reps,
    ...('count' in line ? { count: line.count } : {}),
  }))
}

function rawStoredSets(exerciseId: number, date: string): string | null {
  const rows = rowsOf(exerciseId, date)
  return rows.length === 0 ? null : String(rows[0].sets)
}

function sessionsFor(date: string): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS n FROM workout_logs WHERE user_id = ? AND date = ?')
      .get(USER_ID, date) as { n: number }
  ).n
}

// ─────────────────────────────────────────────────────────────────────────────
// The card's editable rows
//
// Rows are addressed by the draft id the page keys them with, never by position
// and never by accessible name — the accessible name names the exercise, not
// the line. The data-id prefix carries the exercise id and a trailing dash, so
// exercise 1 never matches exercise 10's rows.
// ─────────────────────────────────────────────────────────────────────────────

type RowField = 'set-count' | 'set-reps' | 'set-weight'

const cardOf = (page: Page, exerciseId: number): Locator =>
  page.locator(`[data-id="exercise-card-${exerciseId}"]`)

const rowsOfField = (page: Page, exerciseId: number, field: RowField): Locator =>
  page.locator(`[data-id^="${field}-${exerciseId}-"]`)

function valuesOf(rows: Locator): Promise<string[]> {
  return rows.evaluateAll((elements) =>
    elements.map((element) => (element as HTMLInputElement).value),
  )
}

type ExpectedLine = { readonly count: string; readonly weight: string; readonly reps: string }

async function expectCardLines(
  page: Page,
  exerciseId: number,
  expected: readonly ExpectedLine[],
): Promise<void> {
  await expect(cardOf(page, exerciseId)).toBeVisible()
  await expect(rowsOfField(page, exerciseId, 'set-weight')).toHaveCount(expected.length)

  const [weights, reps, counts] = await Promise.all([
    valuesOf(rowsOfField(page, exerciseId, 'set-weight')),
    valuesOf(rowsOfField(page, exerciseId, 'set-reps')),
    valuesOf(rowsOfField(page, exerciseId, 'set-count')),
  ])

  expect(weights, 'LB inputs').toEqual(expected.map((line) => line.weight))
  expect(reps, 'REPS inputs').toEqual(expected.map((line) => line.reps))
  expect(counts, 'SET inputs').toEqual(expected.map((line) => line.count))
}

async function openTodaysBattle(page: Page): Promise<void> {
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/today`)
}

test.beforeEach(() => {
  ensureSchema(db, process.cwd())
  wipeE2eData(db)
  db.exec('DELETE FROM sqlite_sequence')
  db.prepare('INSERT OR REPLACE INTO users (id, name, is_active) VALUES (?, ?, ?)').run(
    USER_ID,
    'Bruno',
    1,
  )
})

// ─────────────────────────────────────────────────────────────────────────────
// Journey 1 — copy a session and keep it, through the edit
// ─────────────────────────────────────────────────────────────────────────────

test('a copied session survives being edited: the source stays byte-identical, and War Logs and Force Progression count the edited session', async ({
  page,
}) => {
  test.setTimeout(90_000)

  const clock = readClock()
  const bench = seedExerciseScheduledToday('Bench Press', clock.weekday)
  const sourceDay = clock.sameWeekday(1)
  const sourceBytes = seedSession(bench, sourceDay, [
    { weight: 100, reps: 5, count: 3 },
    { weight: 60, reps: 8, count: 1 },
  ])

  await openTodaysBattle(page)
  await expectCardLines(page, bench, [
    { weight: '100', reps: '5', count: '3' },
    { weight: '60', reps: '8', count: '1' },
  ])

  // Edit the first copied line, then add a set beside it.
  await rowsOfField(page, bench, 'set-weight').first().fill('135')
  await page.locator(`[data-id="add-set-${bench}"]`).click()
  await expect(rowsOfField(page, bench, 'set-weight')).toHaveCount(3)
  const draftId = await rowsOfField(page, bench, 'set-weight')
    .last()
    .evaluate((element) => element.getAttribute('data-id')?.split('-').pop() ?? '')
  await page.locator(`[data-id="set-count-${bench}-${draftId}"]`).fill('2')
  await page.locator(`[data-id="set-weight-${bench}-${draftId}"]`).fill('95')
  await page.locator(`[data-id="set-reps-${bench}-${draftId}"]`).fill('10')

  // DEBOUNCE_MS is 5000 in src/app/today/page.tsx; the save is awaited by its
  // effect on the store, never by a fixed wait.
  await expect
    .poll(() => storedFigures(bench, clock.today), {
      message: 'the edit and the added set were written through logWorkoutAction',
      timeout: 30_000,
      intervals: [250],
    })
    .toEqual([
      { weight: 135, reps: 5, count: 3 },
      { weight: 60, reps: 8, count: 1 },
      { weight: 95, reps: 10, count: 2 },
    ])

  // The session it was copied from reads exactly as it did.
  expect(rawStoredSets(bench, sourceDay), 'the source is byte-identical').toBe(sourceBytes)

  // The edit is the day's stored truth after a reload, not just on screen.
  await page.reload()
  await expectCardLines(page, bench, [
    { weight: '135', reps: '5', count: '3' },
    { weight: '60', reps: '8', count: '1' },
    { weight: '95', reps: '10', count: '2' },
  ])

  // 135×5×3 = 2025, 60×8×1 = 480 and 95×10×2 = 1900, so today's volume is
  // 4,405 — the edited session, not the copy's 1,980.
  await travelTo(page, 'HISTORY')
  const todayEntry = page.locator(`#history-date-${clock.today}`)
  await expect(todayEntry).toBeVisible()
  await expect(todayEntry).toContainText('Bench Press')
  await expect(todayEntry.locator('[data-id="history-total-volume"]')).toHaveText('4,405')

  await travelTo(page, 'PROGRESS')
  await expect(page.locator('#progress-page')).toBeVisible()
  await expect(page.getByText('LOADING...')).not.toBeVisible()
  const selector = page.locator('[id="progress-exercise-selector"] select')
  await expect(selector.locator('option')).toContainText(['ALL EXERCISES', 'Bench Press'])
  await selector.selectOption('Bench Press')
  await page.getByRole('button', { name: 'session' }).click()
  await expect(page.getByRole('heading', { name: 'VOLUME BY SESSION' })).toBeVisible()

  // Session granularity groups one bar per stored date: the source session and
  // today's edited one. Bars run oldest first, so the last is today's.
  const bars = page.locator('[id="progress-bar-chart"] .recharts-bar-rectangle')
  await expect(bars).toHaveCount(2)
  await bars.last().click()
  const modal = page.locator('[id="progress-detail-modal"]')
  await expect(modal).toBeVisible()
  await expect(modal.locator('[data-id="progress-exercise-name"]')).toHaveText('Bench Press')
  await expect(modal.locator('[data-id="progress-exercise-volume"]')).toHaveText('4,405 vol')
  await expect(modal.locator('[data-id="progress-total-volume"]')).toHaveText('4,405')
})

// ─────────────────────────────────────────────────────────────────────────────
// Journey 2 — a partial previous week fills from different weeks
// ─────────────────────────────────────────────────────────────────────────────

test('a partial previous week fills from different weeks: each exercise finds its own source, and none borrows a different weekday', async ({
  page,
}) => {
  const clock = readClock()
  const lastWeek = seedExerciseScheduledToday('Bench Press', clock.weekday)
  const twoWeeks = seedExerciseScheduledToday('Squat', clock.weekday)
  const threeWeeks = seedExerciseScheduledToday('Deadlift', clock.weekday)

  // The most recent same-weekday session holds only Bench Press; Squat has to
  // walk back to two weeks and Deadlift to three, each independently.
  seedSession(lastWeek, clock.sameWeekday(1), [{ weight: 95, reps: 6, count: 2 }])
  seedSession(twoWeeks, clock.sameWeekday(2), [{ weight: 185, reps: 8, count: 3 }])
  seedSession(threeWeeks, clock.sameWeekday(3), [{ weight: 225, reps: 5, count: 1 }])
  // A nearer session on a DIFFERENT weekday: a copy that ignored the weekday,
  // or the repo lookup without its weekday filter, would take this one for
  // Bench Press instead of last week's.
  seedSession(lastWeek, clock.daysBack(1), [{ weight: 315, reps: 2, count: 4 }])

  await openTodaysBattle(page)

  await expectCardLines(page, lastWeek, [{ weight: '95', reps: '6', count: '2' }])
  await expectCardLines(page, twoWeeks, [{ weight: '185', reps: '8', count: '3' }])
  await expectCardLines(page, threeWeeks, [{ weight: '225', reps: '5', count: '1' }])

  expect(storedFigures(lastWeek, clock.today), 'Bench from last week').toEqual([
    { weight: 95, reps: 6, count: 2 },
  ])
  expect(storedFigures(twoWeeks, clock.today), 'Squat from two weeks back').toEqual([
    { weight: 185, reps: 8, count: 3 },
  ])
  expect(storedFigures(threeWeeks, clock.today), 'Deadlift from three weeks back').toEqual([
    { weight: 225, reps: 5, count: 1 },
  ])
})

// ─────────────────────────────────────────────────────────────────────────────
// Journey 3 — clear the day and stay cleared, starting from a copy-filled day
// ─────────────────────────────────────────────────────────────────────────────

test('the day the copy filled stays cleared: CLEAR TODAY empties it, leaving and returning does not refill it, and a hand-logged set then sticks', async ({
  page,
}) => {
  test.setTimeout(90_000)

  const clock = readClock()
  const bench = seedExerciseScheduledToday('Bench Press', clock.weekday)
  seedSession(bench, clock.sameWeekday(1), [
    { weight: 100, reps: 5, count: 3 },
    { weight: 60, reps: 8, count: 1 },
  ])

  await openTodaysBattle(page)
  await expectCardLines(page, bench, [
    { weight: '100', reps: '5', count: '3' },
    { weight: '60', reps: '8', count: '1' },
  ])

  await expect(page.locator('[data-id="clear-today-button"]')).toBeEnabled()
  await page.locator('[data-id="clear-today-button"]').click()

  // Every exercise drops to zero sets and the exercise itself stays scheduled.
  await expectCardLines(page, bench, [])
  await expect(cardOf(page, bench)).toContainText('Bench Press')
  await expect(page.locator('[data-id="clear-today-announcement"]')).toHaveText(
    'Cleared 1 session for today.',
  )
  await expect
    .poll(() => sessionsFor(clock.today), { message: 'today’s rows are gone' })
    .toBe(0)

  // Leave and come back: the mount effect re-runs with a live source one week
  // back sitting in the store, and the day is still empty.
  await travelTo(page, 'HISTORY')
  await expect(page.locator('#history-page')).toBeVisible()
  await travelTo(page, 'WORKOUT')
  await expectCardLines(page, bench, [{ weight: '', reps: '', count: '' }])
  expect(sessionsFor(clock.today), 'the copy injected nothing').toBe(0)

  // Log one set by hand into the blank card.
  const draftId = await rowsOfField(page, bench, 'set-weight')
    .first()
    .evaluate((element) => element.getAttribute('data-id')?.split('-').pop() ?? '')
  await page.locator(`[data-id="set-count-${bench}-${draftId}"]`).fill('2')
  await page.locator(`[data-id="set-weight-${bench}-${draftId}"]`).fill('225')
  await page.locator(`[data-id="set-reps-${bench}-${draftId}"]`).fill('6')

  await expect
    .poll(() => storedFigures(bench, clock.today), {
      message: 'the hand-logged set was written through logWorkoutAction',
      timeout: 30_000,
      intervals: [250],
    })
    .toEqual([{ weight: 225, reps: 6, count: 2 }])

  // Leave and return, and reload: his set is the day's session, and nothing
  // re-copies over it.
  await travelTo(page, 'HISTORY')
  await expect(page.locator('#history-page')).toBeVisible()
  await travelTo(page, 'WORKOUT')
  await expectCardLines(page, bench, [{ weight: '225', reps: '6', count: '2' }])

  await page.reload()
  await expectCardLines(page, bench, [{ weight: '225', reps: '6', count: '2' }])
  expect(storedFigures(bench, clock.today), 'his own row is the only one').toEqual([
    { weight: 225, reps: 6, count: 2 },
  ])
})