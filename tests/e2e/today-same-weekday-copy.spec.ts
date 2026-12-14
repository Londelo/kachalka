import { test, expect, type Locator, type Page } from '@playwright/test'

import { jsDayToAppIndex } from '@/shared/utils/date'

import { ensureSchema, openE2eDatabase, wipeE2eData } from '../harness/e2e-database'
import { getE2eBaseUrl } from './e2e-config'
import { loginAsBruno, travelTo } from './helpers'

// ─────────────────────────────────────────────────────────────────────────────
// The composition proof for the same-weekday copy.
//
// Every piece of this feature is unit-proven alone, against mocks:
//   tests/unit/features/workout/copy-same-weekday-sessions.spec.ts — the use case's
//     decision table, its fold, its one clock, its minted ids, its argument discipline.
//   tests/unit/features/workout/workout-repo-impl.spec.ts — the same-weekday lookup's
//     boundaries: strictly-before, the two weekday wraps, unknown ids, malformed dates.
//   tests/unit/features/workout/workout-server-actions.spec.ts — the action's error arms.
//
// Nothing proved they are CONNECTED. This file proves exactly that, and only that: the
// mount effect at src/app/today/page.tsx really calls copyTodaySessionsAction, the action
// really wires the three SQLite repos and the injected id generator into the use case, the
// use case really reaches findMostRecentSameWeekdayBefore, and what it creates really lands
// in workout_logs and really comes back up through getTodayWorkoutsAction into the card's
// editable inputs.
//
// Nothing inside the feature is mocked. The repositories, the use case, the server action
// and the page ARE the subject; the only outside world here is the browser.
// ─────────────────────────────────────────────────────────────────────────────

const BASE_URL = getE2eBaseUrl()
const USER_ID = 1

const db = openE2eDatabase()
ensureSchema(db, process.cwd())

// ONE CLOCK PER TEST, STEPPED IN WHOLE DAYS.
//
// The page and the use case both read the LOCAL calendar day and the LOCAL weekday
// (getTodayLocalDate(now) and jsDayToAppIndex(now.getDay()) — src/features/workout/
// copy-same-weekday-sessions.ts, one Date read twice). So every date this file seeds and
// every date it asserts is a local day stepped off one local Date.
//
// The step is setDate(getDate() - 7 * k), never a subtraction of milliseconds. A
// millisecond walk is 7 * 7 * 86_400_000 ms and is blind to a DST transition: cross one
// and the "same weekday" source silently lands six or eight days off, the weekday
// predicate in the repo's strftime filter refuses it, and the suite goes red two days a
// year in a way that reads as flake rather than as the bug it is. Stepping the calendar
// field cannot drift: the weekday of the result is the weekday of the input, always.
//
// Each test calls readClock() once and derives today, the weekday and every source day
// from that one instant, so the file can never seed a routine on one day and assert a row
// against its neighbour.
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

// `id` is on the wire but is never asserted by value: the copy mints each line's id through
// the injected generateId, so it is a random hex. Its presence and uniqueness are the
// contract; its value is not. See storedFigures() and storedSetIds().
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

// Stored the way repo create() stores it: JSON.stringify the lines, then let the
// text('sets', { mode: 'json' }) column stringify once more. The read path parses exactly
// once, so the copy's decoder meets the same arrival shape here that it meets in
// production — a source seeded in the wrong shape would be testing the decoder, not the
// copy. Returns the exact bytes written, so a journey can accuse the copy of editing them.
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

function storedLines(exerciseId: number, date: string): StoredLine[] | null {
  const rows = rowsOf(exerciseId, date)
  return rows.length === 0 ? null : decode(rows[0].sets)
}

// The figures a stored row holds, with the minted id stripped so a toEqual can name the
// contract without also demanding a random hex.
function storedFigures(exerciseId: number, date: string): StoredLine[] | null {
  const lines = storedLines(exerciseId, date)
  return (
    lines?.map((line) => ({
      weight: line.weight,
      reps: line.reps,
      ...('count' in line ? { count: line.count } : {}),
    })) ?? null
  )
}

function storedSetIds(exerciseId: number, date: string): string[] | null {
  return storedLines(exerciseId, date)?.map((line) => line.id ?? '') ?? null
}

function rawStoredSets(exerciseId: number, date: string): string | null {
  const rows = rowsOf(exerciseId, date)
  return rows.length === 0 ? null : String(rows[0].sets)
}

function storedRowCount(exerciseId: number, date: string): number {
  return rowsOf(exerciseId, date).length
}

// ─────────────────────────────────────────────────────────────────────────────
// The card's editable rows
//
// A card's rows are addressed by the draft id the page keys them with, never by position
// and never by accessible name: the accessible name names the exercise, not the line, so
// it stops addressing anything the moment a card holds two lines — and every fixture here
// that matters holds two. The data-id prefix carries the exercise id and a trailing dash,
// so exercise 1 never matches exercise 10's rows.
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

// The one screen read in this file: count, weight and reps of every editable row, in the
// order the page renders them. All three fields, always — a read that dropped `count`
// would let the copy lose the counted-sets field and every journey below stay green.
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
// 1. The copy lands, is editable, survives a reload, and is stored
// ─────────────────────────────────────────────────────────────────────────────

test('opening Today’s Battle copies the last same-weekday session into the editable list, keeps it across a reload, and stores it with weight, reps and count', async ({
  page,
}) => {
  const clock = readClock()
  const exerciseId = seedExerciseScheduledToday('Bench Press', clock.weekday)
  // The source's lines carry their own ids, so the copy minting fresh ones is something this
  // test can actually observe being done rather than merely failing to notice absent.
  seedSession(exerciseId, clock.sameWeekday(1), [
    { id: 'source-line-1', weight: 100, reps: 5, count: 3 },
    { id: 'source-line-2', weight: 60, reps: 8, count: 1 },
  ])

  await openTodaysBattle(page)

  // The copied lines are in the EDITABLE inputs, not a read-only view of the old session.
  await expectCardLines(page, exerciseId, [
    { weight: '100', reps: '5', count: '3' },
    { weight: '60', reps: '8', count: '1' },
  ])

  // A copy that lived only in component state dies here.
  await page.reload()
  await expectCardLines(page, exerciseId, [
    { weight: '100', reps: '5', count: '3' },
    { weight: '60', reps: '8', count: '1' },
  ])

  // And it is a row, dated today, with all three figures on each line.
  expect(storedRowCount(exerciseId, clock.today), 'one copied row for today').toBe(1)
  expect(storedFigures(exerciseId, clock.today)).toEqual([
    { weight: 100, reps: 5, count: 3 },
    { weight: 60, reps: 8, count: 1 },
  ])

  // The id generator the action injects is a real dependency of the copy, not a formality:
  // the source's own line ids must not ride along, or the two sessions would share keys and
  // the page's React list would collide. Distinct, non-empty, and different from the
  // source's — which is what "the injected generateId was actually called per line" looks
  // like from outside.
  const copiedIds = storedSetIds(exerciseId, clock.today)
  const sourceIds = storedSetIds(exerciseId, clock.sameWeekday(1)) ?? []
  expect(copiedIds, 'every copied line carries an id').toEqual([
    expect.any(String),
    expect.any(String),
  ])
  expect(copiedIds?.every((id) => id.length > 0), 'and none of them is blank').toBe(true)
  expect(new Set(copiedIds).size, 'and each line got its own').toBe(2)
  expect(
    copiedIds?.filter((id) => sourceIds.includes(id)),
    'and none of them is the source’s line id riding along',
  ).toEqual([])
})

// ─────────────────────────────────────────────────────────────────────────────
// 2. The source is untouched
// ─────────────────────────────────────────────────────────────────────────────

test('the copy reads the source session and never moves it', async ({ page }) => {
  const clock = readClock()
  const exerciseId = seedExerciseScheduledToday('Deadlift', clock.weekday)
  const sourceDay = clock.sameWeekday(1)
  const seededBytes = seedSession(exerciseId, sourceDay, [
    { weight: 225, reps: 3, count: 5 },
    { weight: 135, reps: 10, count: 2 },
  ])

  await openTodaysBattle(page)

  await expect(rowsOfField(page, exerciseId, 'set-weight')).toHaveCount(2)

  // Byte-for-byte: the copy is a read, not a move and not a rewrite through the fold.
  expect(rawStoredSets(exerciseId, sourceDay), 'the source column is exactly what was seeded').toBe(
    seededBytes,
  )
  expect(storedRowCount(exerciseId, sourceDay), 'no second row on the source day').toBe(1)
})

// ─────────────────────────────────────────────────────────────────────────────
// 3. Per exercise, independently — including the one that must NOT be copied
// ─────────────────────────────────────────────────────────────────────────────

test('three scheduled exercises decide independently, and the one whose only session is on another weekday is not copied', async ({
  page,
}) => {
  const clock = readClock()
  const withSource = seedExerciseScheduledToday('Copied Press', clock.weekday)
  const neverLogged = seedExerciseScheduledToday('Never Logged', clock.weekday)
  const otherWeekdayOnly = seedExerciseScheduledToday('Other Weekday Only', clock.weekday)

  seedSession(withSource, clock.sameWeekday(1), [{ weight: 95, reps: 6, count: 2 }])
  // The composition proof: a session exists, it is legal, and it is nearer than seven days
  // back — but it is on a different weekday. A copy that reached the lookup without the
  // weekday argument, or the lookup with its strftime filter dropped, would copy this one.
  seedSession(otherWeekdayOnly, clock.daysBack(1), [{ weight: 315, reps: 2, count: 4 }])

  await openTodaysBattle(page)

  await expectCardLines(page, withSource, [{ weight: '95', reps: '6', count: '2' }])

  // No source at all, and a wrong-weekday source, both arrive as the card the copy never
  // touched: one blank row, every field empty. An exercise with no log today is not a key
  // in getTodayWorkoutsAction's map at all, so the page falls back to a single blank draft
  // — which is exactly what "nothing was copied" looks like on this screen, and what a copy
  // that leaked the wrong exercise's figures would break.
  const untouchedCard: readonly ExpectedLine[] = [{ weight: '', reps: '', count: '' }]
  await expectCardLines(page, neverLogged, untouchedCard)
  await expectCardLines(page, otherWeekdayOnly, untouchedCard)

  expect(storedFigures(withSource, clock.today), 'the one with a same-weekday source').toEqual([
    { weight: 95, reps: 6, count: 2 },
  ])
  expect(storedLines(neverLogged, clock.today), 'the one with no source').toBeNull()
  expect(storedLines(otherWeekdayOnly, clock.today), 'the wrong-weekday one').toBeNull()
})

// ─────────────────────────────────────────────────────────────────────────────
// 4. Already logged today is never touched
// ─────────────────────────────────────────────────────────────────────────────

test('a session already logged today is left exactly as it is, even when a same-weekday source exists', async ({
  page,
}) => {
  const clock = readClock()
  const exerciseId = seedExerciseScheduledToday('Squat', clock.weekday)

  const todayBytes = seedSession(exerciseId, clock.today, [{ weight: 75, reps: 10, count: 2 }])
  seedSession(exerciseId, clock.sameWeekday(1), [{ weight: 100, reps: 5, count: 3 }])

  await openTodaysBattle(page)

  // The screen shows today's own figures, one line, and none of the source's.
  await expectCardLines(page, exerciseId, [{ weight: '75', reps: '10', count: '2' }])

  expect(rawStoredSets(exerciseId, clock.today), 'today’s row is untouched').toBe(todayBytes)
  expect(storedRowCount(exerciseId, clock.today), 'no extra line, no second row').toBe(1)
})

// ─────────────────────────────────────────────────────────────────────────────
// 5. Reopening does not re-copy
// ─────────────────────────────────────────────────────────────────────────────

test('reopening Today’s Battle — by reload, by drawer, and by a fresh browser context — never doubles the copied rows', async ({
  page,
  browser,
}) => {
  const clock = readClock()
  const exerciseId = seedExerciseScheduledToday('Overhead Press', clock.weekday)
  seedSession(exerciseId, clock.sameWeekday(1), [
    { weight: 100, reps: 5, count: 3 },
    { weight: 60, reps: 8, count: 1 },
  ])
  const copied = [
    { weight: '100', reps: '5', count: '3' },
    { weight: '60', reps: '8', count: '1' },
  ]

  await openTodaysBattle(page)
  await expectCardLines(page, exerciseId, copied)

  // A full reload: the component is destroyed and rebuilt, the ref guard is gone with it.
  await page.reload()
  await expectCardLines(page, exerciseId, copied)
  expect(storedRowCount(exerciseId, clock.today), 'one row after the reload').toBe(1)

  // The app's own navigation: a client-side unmount and remount of the page.
  await travelTo(page, 'HISTORY')
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible()
  await travelTo(page, 'WORKOUT')
  await expectCardLines(page, exerciseId, copied)
  expect(storedRowCount(exerciseId, clock.today), 'one row after the drawer round trip').toBe(1)

  // A brand-new session: no ref, no component, no client cache of any kind.
  const freshContext = await browser.newContext()
  const freshPage = await freshContext.newPage()
  await openTodaysBattle(freshPage)
  await expectCardLines(freshPage, exerciseId, copied)
  await freshContext.close()

  expect(storedRowCount(exerciseId, clock.today), 'one row after all four openings').toBe(1)
  expect(storedFigures(exerciseId, clock.today), 'and still exactly the two copied lines').toEqual([
    { weight: 100, reps: 5, count: 3 },
    { weight: 60, reps: 8, count: 1 },
  ])
})

// ─────────────────────────────────────────────────────────────────────────────
// 6. Only opening Today's Battle copies
// ─────────────────────────────────────────────────────────────────────────────

test('the rest of the app copies nothing: /plan, /history and /progress leave the source alone until /today is opened', async ({
  page,
}) => {
  const clock = readClock()
  const exerciseId = seedExerciseScheduledToday('Row', clock.weekday)
  seedSession(exerciseId, clock.sameWeekday(1), [{ weight: 185, reps: 8, count: 3 }])

  await loginAsBruno(page)

  // Every other screen the commander can reach, each proven to have actually loaded. None
  // of them may copy: the trigger is this page's mount effect, not the app's boot and not
  // the shell.
  await page.goto(`${BASE_URL}/plan`)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible()
  await page.goto(`${BASE_URL}/progress`)
  await expect(page.getByRole('heading', { name: 'FORCE PROGRESSION' })).toBeVisible()

  expect(storedLines(exerciseId, clock.today), 'nothing copied before /today').toBeNull()

  await page.goto(`${BASE_URL}/today`)
  await expectCardLines(page, exerciseId, [{ weight: '185', reps: '8', count: '3' }])
  expect(storedRowCount(exerciseId, clock.today), 'the page is the trigger').toBe(1)
})

// ─────────────────────────────────────────────────────────────────────────────
// 7. No past-session control survives
// ─────────────────────────────────────────────────────────────────────────────

test('no past-session toggle, badge, row container, row or placeholder remains on the card, which renders as an ordinary editable card', async ({
  page,
}) => {
  const clock = readClock()
  const exerciseId = seedExerciseScheduledToday('Pull-Up', clock.weekday)
  // The state the removed view used to switch on: a past same-weekday session exists AND
  // today has figures of its own. If any of the toggle, the badge or the read-only rows
  // survived, this is the fixture that would bring them back on screen.
  seedSession(exerciseId, clock.sameWeekday(1), [
    { weight: 145, reps: 7, count: 2 },
    { weight: 95, reps: 12, count: 1 },
  ])

  await openTodaysBattle(page)

  const card = cardOf(page, exerciseId)
  await expect(card).toBeVisible()

  // The five controls the past-session view carried, by the data-ids they were rendered
  // with (src/app/today/page.tsx as of cdc7f5c). The badge carried no data-id, so it is
  // gone by its own text.
  await expect(card.locator('[data-id^="toggle-view-"]')).toHaveCount(0)
  await expect(card.locator('[data-id^="past-session-rows-"]')).toHaveCount(0)
  await expect(card.locator('[data-id^="past-session-line-"]')).toHaveCount(0)
  await expect(card.locator('[data-id^="past-session-empty-"]')).toHaveCount(0)
  await expect(card.getByText('VIEWING LAST SESSION')).toHaveCount(0)

  // And the card is an ordinary editable card: its own name, its ADD A SET control, and the
  // copied session sitting in the same editable inputs a hand-logged session uses — not in
  // a read-only list beside them.
  await expect(card.getByRole('heading', { name: 'Pull-Up' })).toBeVisible()
  await expect(card.getByRole('button', { name: 'ADD A SET' })).toBeVisible()
  await expectCardLines(page, exerciseId, [
    { weight: '145', reps: '7', count: '2' },
    { weight: '95', reps: '12', count: '1' },
  ])
})

// ─────────────────────────────────────────────────────────────────────────────
// 8. A copied session counts as a real session downstream
//
// /history and /progress are visited only to prove the copied row is a real row — a copy
// that only looks right on the page is not a session. Neither page is re-tested here;
// tests/e2e/history-page.spec.ts and tests/e2e/progress-page.spec.ts own those screens.
// ─────────────────────────────────────────────────────────────────────────────

test('a copied session is a real session: it appears in the War Logs under today and counts as its own bar on Force Progression', async ({
  page,
}) => {
  const clock = readClock()
  const exerciseId = seedExerciseScheduledToday('Bench Press', clock.weekday)
  // 100×5×3 = 1500 and 60×8×1 = 480, so the session's volume is 1980 and its set count 4.
  seedSession(exerciseId, clock.sameWeekday(1), [
    { weight: 100, reps: 5, count: 3 },
    { weight: 60, reps: 8, count: 1 },
  ])

  await openTodaysBattle(page)
  await expectCardLines(page, exerciseId, [
    { weight: '100', reps: '5', count: '3' },
    { weight: '60', reps: '8', count: '1' },
  ])

  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible()
  const todayEntry = page.locator(`#history-date-${clock.today}`)
  await expect(todayEntry).toBeVisible()
  await expect(todayEntry).toContainText('Bench Press')
  await expect(todayEntry.locator('[data-id="history-total-volume"]')).toHaveText('1,980')

  await page.goto(`${BASE_URL}/progress`)
  await expect(page.getByRole('heading', { name: 'FORCE PROGRESSION' })).toBeVisible()
  await expect(page.getByText('LOADING...')).not.toBeVisible()

  // The exercises-with-logs door: an exercise whose only log is the copy is listed at all.
  const selector = page.locator('[id="progress-exercise-selector"] select')
  await expect(selector.locator('option')).toContainText(['ALL EXERCISES', 'Bench Press'])
  await selector.selectOption('Bench Press')

  // Session granularity groups one bar per stored date, so two bars means the copied row
  // is counted as a session in its own right, alongside the source it came from.
  await page.getByRole('button', { name: 'session' }).click()
  await expect(page.locator('[id="progress-bar-chart"] .recharts-bar-rectangle')).toHaveCount(2)

  await page.locator('[id="progress-bar-chart"] .recharts-bar-rectangle').first().click()
  const modal = page.locator('[id="progress-detail-modal"]')
  await expect(modal).toBeVisible()
  await expect(modal.locator('[data-id="progress-exercise-volume"]')).toHaveText('1,980 vol')
})

// ─────────────────────────────────────────────────────────────────────────────
// 9. A pre-counted-set source arrives with a count
// ─────────────────────────────────────────────────────────────────────────────

test('a source whose stored lines carry no count arrives as a count of 1, on screen and in the row', async ({
  page,
}) => {
  const clock = readClock()
  const exerciseId = seedExerciseScheduledToday('Farmer Carry', clock.weekday)
  // The pre-counted-sets shape: no `count` key at all, the way rows written before counted
  // sets were stored.
  seedSession(exerciseId, clock.sameWeekday(1), [
    { weight: 100, reps: 5 },
    { weight: 60, reps: 8 },
  ])

  await openTodaysBattle(page)

  // '1' and not '' is the whole assertion: the page renders an absent count as an empty
  // input showing its placeholder, so a copy that dropped the field would leave '' here.
  await expectCardLines(page, exerciseId, [
    { weight: '100', reps: '5', count: '1' },
    { weight: '60', reps: '8', count: '1' },
  ])

  expect(storedFigures(exerciseId, clock.today), 'the copy landed').toEqual([
    { weight: 100, reps: 5, count: 1 },
    { weight: 60, reps: 8, count: 1 },
  ])
  // The key is really written, not merely read back as 1 by a fallback on the way out:
  // toEqual cannot tell a present 1 from an absent one, this can.
  const copiedLines = storedLines(exerciseId, clock.today) ?? []
  expect(
    copiedLines.map((line) => Object.prototype.hasOwnProperty.call(line, 'count')),
    'each stored line carries its own count',
  ).toEqual([true, true])
})
