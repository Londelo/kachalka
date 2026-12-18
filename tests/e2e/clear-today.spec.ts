import { test, expect, type APIResponse, type Locator, type Page, type Route } from '@playwright/test'

import { jsDayToAppIndex } from '@/shared/utils/date'

import { ensureSchema, openE2eDatabase, wipeE2eData } from '../harness/e2e-database'
import { getE2eBaseUrl } from './e2e-config'
import { loginAsBruno, loginAsUserId, travelTo } from './helpers'

// ─────────────────────────────────────────────────────────────────────────────
// The composition proof for CLEAR TODAY.
//
// The micro tier already proved every piece alone, against mocks:
//   cleared-day.spec.ts — createClearedDayKey's validation matrix.
//   cleared-day-repo-impl.spec.ts — find/mark/unmark, idempotency, the unique pair, the FK.
//   clear-today.spec.ts (unit) — the delete-then-mark order and deletedCount.
//   check-today-cleared.spec.ts — the three verdicts and their fail-closed handling.
//   copy-same-weekday-sessions.spec.ts — the cleared-day guard's decision table.
//   workout-server-actions.spec.ts — clearTodayAction's envelopes and 'Unknown error'.
//
// None of that can see whether the button is wired to the action, whether the action's
// deletes reach the same SQLite file the page reads back, whether the marker the press
// writes is the marker the copy's guard reads, or whether the day STAYS cleared once the
// client tree is thrown away and rebuilt. That is this file, and only that.
//
// Nothing inside the feature is mocked. The page, the server actions, the use cases and
// the SQLite repositories ARE the subject, over a real HTTP round trip on a real clock.
// ─────────────────────────────────────────────────────────────────────────────

const BASE_URL = getE2eBaseUrl()
const BRUNO = 1
const OTHER_COMMANDER = 2

const db = openE2eDatabase()
ensureSchema(db, process.cwd())

type Clock = {
  readonly today: string
  readonly weekday: number
  readonly daysBack: (days: number) => string
  readonly sameWeekday: (weeksBack: number) => string
}

// One local instant per test, every day stepped off it by the calendar field. The page
// reads getTodayLocalDate() and jsDayToAppIndex(new Date().getDay()) — both local — so a
// millisecond walk across a DST boundary would seed the source six or eight days off and
// turn a real refusal to copy into a red run that reads as flake.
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

function seedUser(id: number, name: string): void {
  db.prepare('INSERT OR REPLACE INTO users (id, name, is_active) VALUES (?, ?, ?)').run(
    id,
    name,
    1,
  )
}

function seedExerciseScheduledToday(userId: number, name: string, weekday: number): number {
  const exerciseId = Number(
    db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, ?)').run(name, userId)
      .lastInsertRowid,
  )
  db.prepare(
    'INSERT INTO user_routines (user_id, exercise_id, day_of_week) VALUES (?, ?, ?)',
  ).run(userId, exerciseId, weekday)
  return exerciseId
}

// Stored the way repo create() stores it: stringify the lines, then let the json-mode text
// column stringify once more, so the read path parses exactly once as it does in production.
function seedSession(
  userId: number,
  exerciseId: number,
  date: string,
  lines: readonly StoredLine[],
): void {
  const stamp = Math.floor(Date.now() / 1000)
  db.prepare(
    'INSERT INTO workout_logs (user_id, exercise_id, date, sets, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(userId, exerciseId, date, JSON.stringify(JSON.stringify(lines)), stamp, stamp)
}

function storedRows(userId: number, exerciseId: number, date: string): { id: number; sets: unknown }[] {
  return db
    .prepare(
      'SELECT id, sets FROM workout_logs WHERE user_id = ? AND exercise_id = ? AND date = ? ORDER BY id',
    )
    .all(userId, exerciseId, date) as { id: number; sets: unknown }[]
}

function storedFigures(
  userId: number,
  exerciseId: number,
  date: string,
): StoredLine[] | null {
  const rows = storedRows(userId, exerciseId, date)
  if (rows.length === 0) return null
  const once = typeof rows[0].sets === 'string' ? JSON.parse(rows[0].sets) : rows[0].sets
  const lines = typeof once === 'string' ? JSON.parse(once) : once
  if (!Array.isArray(lines)) throw new Error(`workout_logs.sets is not an array: ${JSON.stringify(rows[0].sets)}`)
  return (lines as StoredLine[]).map((line) => ({
    weight: line.weight,
    reps: line.reps,
    ...('count' in line ? { count: line.count } : {}),
  }))
}

function rawStoredSets(userId: number, exerciseId: number, date: string): string | null {
  const rows = storedRows(userId, exerciseId, date)
  return rows.length === 0 ? null : String(rows[0].sets)
}

function sessionsFor(userId: number, date: string): number {
  return (
    db
      .prepare('SELECT COUNT(*) AS n FROM workout_logs WHERE user_id = ? AND date = ?')
      .get(userId, date) as { n: number }
  ).n
}

function assignmentsFor(userId: number): number {
  return (
    db.prepare('SELECT COUNT(*) AS n FROM user_routines WHERE user_id = ?').get(userId) as {
      n: number
    }
  ).n
}

function clearedDayRows(userId: number, date: string): { id: number }[] {
  return db
    .prepare('SELECT id FROM cleared_days WHERE user_id = ? AND date = ?')
    .all(userId, date) as { id: number }[]
}

function clearedDayCount(): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM cleared_days').get() as { n: number }).n
}

// ─────────────────────────────────────────────────────────────────────────────
// The card's editable rows
//
// Rows are addressed by the draft id the page keys them with, never by position and never
// by accessible name — the accessible name names the exercise, not the line.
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

async function expectCardLines(
  page: Page,
  exerciseId: number,
  expected: readonly { count: string; weight: string; reps: string }[],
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

const clearButton = (page: Page): Locator => page.locator('[data-id="clear-today-button"]')

async function pressClearToday(page: Page): Promise<void> {
  await expect(clearButton(page)).toBeEnabled()
  await clearButton(page).click()
}

async function openTodaysBattle(page: Page, userId: number = BRUNO): Promise<void> {
  await loginAsUserId(page, userId)
  await page.goto(`${BASE_URL}/today`)
}

const STORE_REFUSAL = 'kachalka-e2e-the-store-refused-this-delete'

function refuseDeletesOnWorkoutLogs(): void {
  db.exec(
    `CREATE TRIGGER kachalka_e2e_refuse_delete BEFORE DELETE ON workout_logs
       BEGIN SELECT RAISE(ABORT, '${STORE_REFUSAL}'); END`,
  )
}

function stopRefusingDeletes(): void {
  db.exec('DROP TRIGGER IF EXISTS kachalka_e2e_refuse_delete')
}

test.beforeEach(() => {
  ensureSchema(db, process.cwd())
  stopRefusingDeletes()
  wipeE2eData(db)
  db.exec('DELETE FROM sqlite_sequence')
  // A marker left over from an earlier run makes every "it stayed cleared" assertion below
  // vacuous — the day would be empty because it was already marked, not because the press
  // cleared it. So the table is proved empty, not trusted.
  expect(clearedDayCount(), 'cleared_days starts every test empty').toBe(0)
  seedUser(BRUNO, 'Bruno')
})

test.afterEach(() => {
  stopRefusingDeletes()
  db.exec('DELETE FROM cleared_days')
})

// ─────────────────────────────────────────────────────────────────────────────
// 1. The button is the page's own control, in the place it was promised
// ─────────────────────────────────────────────────────────────────────────────

test('the populated day carries exactly one CLEAR TODAY button, after the last card and outside every card', async ({
  page,
}) => {
  const clock = readClock()
  const first = seedExerciseScheduledToday(BRUNO, 'Bench Press', clock.weekday)
  const second = seedExerciseScheduledToday(BRUNO, 'Squat', clock.weekday)

  await openTodaysBattle(page)
  await expect(cardOf(page, first)).toBeVisible()
  await expect(cardOf(page, second)).toBeVisible()

  await expect(page.getByRole('button', { name: 'CLEAR TODAY' })).toHaveCount(1)
  await expect(clearButton(page)).toHaveCount(1)

  const placement = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('[data-id^="exercise-card-"]'))
    const button = document.querySelector('[data-id="clear-today-button"]')
    if (!button) return null
    const last = cards[cards.length - 1]
    return {
      cardCount: cards.length,
      followsLastCard: last
        ? Boolean(last.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING)
        : false,
      nestedInACard: Boolean(button.closest('[data-id^="exercise-card-"]')),
    }
  })

  expect(placement, 'the button is in the page').not.toBeNull()
  expect(placement?.cardCount, 'two cards are rendered').toBe(2)
  expect(placement?.followsLastCard, 'the button follows the final card').toBe(true)
  expect(placement?.nestedInACard, 'the button belongs to no card').toBe(false)
})

// ─────────────────────────────────────────────────────────────────────────────
// 2. The press: button → action → use case → SQLite, and the screen follows
// ─────────────────────────────────────────────────────────────────────────────

test('pressing CLEAR TODAY empties every card on screen, deletes today’s rows, leaves the routine alone, and announces it', async ({
  page,
}) => {
  const clock = readClock()
  const bench = seedExerciseScheduledToday(BRUNO, 'Bench Press', clock.weekday)
  const squat = seedExerciseScheduledToday(BRUNO, 'Squat', clock.weekday)
  seedSession(BRUNO, bench, clock.today, [{ weight: 100, reps: 5, count: 3 }])
  seedSession(BRUNO, squat, clock.today, [
    { weight: 200, reps: 5, count: 2 },
    { weight: 225, reps: 3, count: 1 },
  ])

  await openTodaysBattle(page)
  await expectCardLines(page, bench, [{ weight: '100', reps: '5', count: '3' }])
  await expectCardLines(page, squat, [
    { weight: '200', reps: '5', count: '2' },
    { weight: '225', reps: '3', count: '1' },
  ])
  expect(sessionsFor(BRUNO, clock.today), 'two sessions exist before the press').toBe(2)

  await pressClearToday(page)

  // The page's own success shape: rows gone, names still there, one announcement naming
  // the count the use case actually returned.
  await expectCardLines(page, bench, [])
  await expectCardLines(page, squat, [])
  await expect(cardOf(page, bench)).toContainText('Bench Press')
  await expect(cardOf(page, squat)).toContainText('Squat')
  await expect(page.locator('[data-id="clear-today-announcement"]')).toHaveText(
    'Cleared 2 sessions for today.',
  )
  await expect(page.locator('[data-id="clear-today-error"]')).toHaveCount(0)

  // And it is the store that changed, not the component.
  await expect
    .poll(() => sessionsFor(BRUNO, clock.today), { message: 'today’s rows are gone' })
    .toBe(0)
  expect(assignmentsFor(BRUNO), 'the routine survives the clear').toBe(2)
})

// ─────────────────────────────────────────────────────────────────────────────
// 3 & 4. The day stays cleared once the client tree is thrown away
//
// Both journeys re-run the mount effect, which calls copyTodaySessionsAction again with a
// real source one week back sitting in the store. A cleared day that only looked empty in
// component state is refilled here, in front of the camera.
// ─────────────────────────────────────────────────────────────────────────────

test('the day stays cleared across client navigation to War Logs and back, and the copy does not refill it', async ({
  page,
}) => {
  const clock = readClock()
  const bench = seedExerciseScheduledToday(BRUNO, 'Bench Press', clock.weekday)
  seedSession(BRUNO, bench, clock.sameWeekday(1), [
    { weight: 100, reps: 5, count: 3 },
    { weight: 60, reps: 8, count: 1 },
  ])
  seedSession(BRUNO, bench, clock.today, [{ weight: 100, reps: 5, count: 3 }])

  await openTodaysBattle(page)
  await expectCardLines(page, bench, [{ weight: '100', reps: '5', count: '3' }])
  await pressClearToday(page)
  await expectCardLines(page, bench, [])
  expect(
    clearedDayRows(BRUNO, clock.today),
    'the press wrote the marker the copy is meant to read',
  ).toHaveLength(1)

  await travelTo(page, 'HISTORY')
  await expect(page.locator('#history-page')).toBeVisible()
  await travelTo(page, 'WORKOUT')

  // A fresh mount: the fallback blank row is back, the copied figures are not.
  await expectCardLines(page, bench, [{ weight: '', reps: '', count: '' }])
  expect(sessionsFor(BRUNO, clock.today), 'the copy injected nothing').toBe(0)
})

test('the day stays cleared across a reload, and the copy does not refill it', async ({ page }) => {
  const clock = readClock()
  const bench = seedExerciseScheduledToday(BRUNO, 'Bench Press', clock.weekday)
  seedSession(BRUNO, bench, clock.sameWeekday(1), [
    { weight: 100, reps: 5, count: 3 },
    { weight: 60, reps: 8, count: 1 },
  ])
  seedSession(BRUNO, bench, clock.today, [{ weight: 100, reps: 5, count: 3 }])

  await openTodaysBattle(page)
  await expectCardLines(page, bench, [{ weight: '100', reps: '5', count: '3' }])
  await pressClearToday(page)
  await expectCardLines(page, bench, [])
  expect(
    clearedDayRows(BRUNO, clock.today),
    'the press wrote the marker the copy is meant to read',
  ).toHaveLength(1)

  await page.reload()

  await expectCardLines(page, bench, [{ weight: '', reps: '', count: '' }])
  expect(sessionsFor(BRUNO, clock.today), 'the copy injected nothing').toBe(0)
})

// ─────────────────────────────────────────────────────────────────────────────
// 5. The day reads empty everywhere else in the feature too
// ─────────────────────────────────────────────────────────────────────────────

test('after the clear the day is absent from War Logs and contributes no bar to Force Progression', async ({
  page,
}) => {
  const clock = readClock()
  const bench = seedExerciseScheduledToday(BRUNO, 'Bench Press', clock.weekday)
  const deadlift = seedExerciseScheduledToday(BRUNO, 'Deadlift', (clock.weekday + 3) % 7)
  // Deadlift owns a different day so War Logs is not trivially empty: its absence proves
  // today was removed, not that nothing was ever logged.
  seedSession(BRUNO, deadlift, clock.daysBack(7), [{ weight: 315, reps: 5, count: 1 }])
  // Bench keeps an older session so it stays listed in the progression selector, and today
  // is its only recent one.
  seedSession(BRUNO, bench, clock.daysBack(14), [{ weight: 135, reps: 5, count: 1 }])
  seedSession(BRUNO, bench, clock.today, [{ weight: 185, reps: 8, count: 2 }])

  await openTodaysBattle(page)
  await expectCardLines(page, bench, [{ weight: '185', reps: '8', count: '2' }])
  await pressClearToday(page)
  await expectCardLines(page, bench, [])

  await travelTo(page, 'HISTORY')
  await expect(page.locator('#history-page')).toBeVisible()
  await expect(page.locator(`#history-date-${clock.daysBack(7)}`)).toBeVisible()
  await expect(page.locator(`#history-date-${clock.today}`)).toHaveCount(0)

  await travelTo(page, 'PROGRESS')
  await expect(page.locator('#progress-page')).toBeVisible()
  await expect(page.getByText('LOADING...')).not.toBeVisible()
  const selector = page.locator('[id="progress-exercise-selector"] select')
  await expect(selector).toContainText('Bench Press')
  await selector.selectOption('Bench Press')
  await page.getByRole('button', { name: 'session' }).click()

  // Asserted as a bar count at session granularity: one bar is the 14-day session alone.
  // Had today's row survived the clear, Bench Press would render two.
  await expect(page.locator('[id="progress-bar-chart"] .recharts-bar-rectangle')).toHaveCount(1)
})

// ─────────────────────────────────────────────────────────────────────────────
// 6 & 7. Logging a set himself ends the cleared day
// ─────────────────────────────────────────────────────────────────────────────

test('after the clear he can log a set himself: it persists across navigation and a reload, is stored for today, and removes the marker', async ({
  page,
}) => {
  test.setTimeout(90_000)

  const clock = readClock()
  const bench = seedExerciseScheduledToday(BRUNO, 'Bench Press', clock.weekday)
  // A live source one week back: with the marker gone the copy is free again, so this
  // journey also proves the marker is the thing that was holding it off.
  seedSession(BRUNO, bench, clock.sameWeekday(1), [{ weight: 100, reps: 5, count: 3 }])
  seedSession(BRUNO, bench, clock.today, [{ weight: 100, reps: 5, count: 3 }])

  await openTodaysBattle(page)
  await expectCardLines(page, bench, [{ weight: '100', reps: '5', count: '3' }])
  await pressClearToday(page)
  await expectCardLines(page, bench, [])

  expect(clearedDayRows(BRUNO, clock.today), 'the marker exists right after the press').toHaveLength(
    1,
  )

  await page.locator(`[data-id="add-set-${bench}"]`).click()
  const row = await rowsOfField(page, bench, 'set-weight').first()
  const draftId = await row.evaluate((el) => el.getAttribute('data-id')?.split('-').pop() ?? '')
  await page.locator(`[data-id="set-count-${bench}-${draftId}"]`).fill('2')
  await page.locator(`[data-id="set-weight-${bench}-${draftId}"]`).fill('225')
  await page.locator(`[data-id="set-reps-${bench}-${draftId}"]`).fill('6')

  // DEBOUNCE_MS is 5000 in src/app/today/page.tsx; the save is awaited by its effect on the
  // store, never by a fixed wait.
  await expect
    .poll(() => storedFigures(BRUNO, bench, clock.today), {
      message: 'the typed set was written through logWorkoutAction',
      timeout: 30_000,
      intervals: [250],
    })
    .toEqual([{ weight: 225, reps: 6, count: 2 }])

  expect(
    clearedDayRows(BRUNO, clock.today),
    'the successful log removed the marker',
  ).toHaveLength(0)

  await travelTo(page, 'HISTORY')
  await expect(page.locator('#history-page')).toBeVisible()
  await travelTo(page, 'WORKOUT')
  await expectCardLines(page, bench, [{ weight: '225', reps: '6', count: '2' }])

  await page.reload()
  await expectCardLines(page, bench, [{ weight: '225', reps: '6', count: '2' }])

  expect(storedFigures(BRUNO, bench, clock.today), 'his own row is the only one').toEqual([
    { weight: 225, reps: 6, count: 2 },
  ])
})

// ─────────────────────────────────────────────────────────────────────────────
// 8. Nothing scheduled means nothing to clear
// ─────────────────────────────────────────────────────────────────────────────

test('a day with nothing scheduled shows the empty panel and no CLEAR TODAY button at all', async ({
  page,
}) => {
  readClock()

  await openTodaysBattle(page)

  await expect(page.getByText('NO WORKOUT SCHEDULED')).toBeVisible()
  await expect(page.getByText('SET UP YOUR ROUTINE IN MY BATTLE PLAN')).toBeVisible()
  await expect(page.locator('[data-id^="exercise-card-"]')).toHaveCount(0)
  await expect(page.locator('[data-id="clear-today-button"]')).toHaveCount(0)
})

test('the empty day’s block names My Battle Plan and its link lands on that screen', async ({
  page,
}) => {
  readClock()

  await openTodaysBattle(page)

  await expect(page.getByText('NO WORKOUT SCHEDULED')).toBeVisible()
  await expect(page.getByText('SET UP YOUR ROUTINE IN MY BATTLE PLAN')).toBeVisible()
  await expect(page.locator('[data-id^="exercise-card-"]')).toHaveCount(0)
  await expect(page.locator('[data-id="clear-today-button"]')).toHaveCount(0)

  // The whole block is the link — the copy is not decoration beside a route, it
  // is the way there.
  await page.getByText('SET UP YOUR ROUTINE IN MY BATTLE PLAN').click()

  await expect(page).toHaveURL(/\/plan$/)
  await expect(page.getByRole('heading', { name: 'MY BATTLE PLAN' })).toBeVisible()
})

// ─────────────────────────────────────────────────────────────────────────────
// 9. One commander’s cleared day is his own
// ─────────────────────────────────────────────────────────────────────────────

test('clearing today for Bruno leaves another commander’s session untouched and still visible', async ({
  page,
}) => {
  const clock = readClock()
  const bench = seedExerciseScheduledToday(BRUNO, 'Bench Press', clock.weekday)
  seedUser(OTHER_COMMANDER, 'Kane')
  const kaneExercise = seedExerciseScheduledToday(OTHER_COMMANDER, 'Clean And Jerk', clock.weekday)

  seedSession(BRUNO, bench, clock.today, [{ weight: 100, reps: 5, count: 3 }])
  seedSession(OTHER_COMMANDER, kaneExercise, clock.today, [{ weight: 95, reps: 2, count: 5 }])
  const kaneBefore = rawStoredSets(OTHER_COMMANDER, kaneExercise, clock.today)
  expect(kaneBefore, "Kane's session is seeded").not.toBeNull()

  await openTodaysBattle(page)
  await expectCardLines(page, bench, [{ weight: '100', reps: '5', count: '3' }])
  await pressClearToday(page)
  await expectCardLines(page, bench, [])

  expect(sessionsFor(BRUNO, clock.today), 'Bruno’s day is empty').toBe(0)
  expect(rawStoredSets(OTHER_COMMANDER, kaneExercise, clock.today), 'Kane’s bytes are unchanged').toBe(
    kaneBefore,
  )
  expect(clearedDayRows(BRUNO, clock.today), 'Bruno holds the marker').toHaveLength(1)
  expect(clearedDayRows(OTHER_COMMANDER, clock.today), 'Kane holds none').toHaveLength(0)

  await loginAsUserId(page, OTHER_COMMANDER)
  await page.goto(`${BASE_URL}/today`)
  await expectCardLines(page, kaneExercise, [{ weight: '95', reps: '2', count: '5' }])
})

// ─────────────────────────────────────────────────────────────────────────────
// 10. A failed clear leaves the page alone
//
// The failure is real, not a stubbed route: a BEFORE DELETE trigger makes the store itself
// refuse the delete, so clearTodayUseCase throws on the first row and never reaches mark().
// The trigger is dropped in a finally and again in beforeEach, so it cannot outlive this
// test and poison the wipe.
// ─────────────────────────────────────────────────────────────────────────────

test('when the store refuses the delete, the error surfaces on the page, the cards keep their rows, and nothing is marked', async ({
  page,
}) => {
  const clock = readClock()
  const bench = seedExerciseScheduledToday(BRUNO, 'Bench Press', clock.weekday)
  seedSession(BRUNO, bench, clock.today, [{ weight: 100, reps: 5, count: 3 }])

  await openTodaysBattle(page)
  await expectCardLines(page, bench, [{ weight: '100', reps: '5', count: '3' }])

  refuseDeletesOnWorkoutLogs()
  try {
    await pressClearToday(page)

    await expect(page.locator('[data-id="clear-today-error"]')).toHaveText(STORE_REFUSAL)
    await expect(page.locator('[data-id="clear-today-announcement"]')).toHaveText('')
    await expectCardLines(page, bench, [{ weight: '100', reps: '5', count: '3' }])
    await expect(clearButton(page)).toBeEnabled()

    expect(sessionsFor(BRUNO, clock.today), 'the row is still there').toBe(1)
    expect(clearedDayRows(BRUNO, clock.today), 'a half-cleared day is never marked').toHaveLength(0)
  } finally {
    stopRefusingDeletes()
  }

  // The page recovers on its own: with the store answering again, the same button clears.
  await clearButton(page).click()
  await expectCardLines(page, bench, [])
  await expect(page.locator('[data-id="clear-today-announcement"]')).toHaveText(
    'Cleared 1 session for today.',
  )
  expect(sessionsFor(BRUNO, clock.today), 'the retry cleared the day').toBe(0)
})

// ─────────────────────────────────────────────────────────────────────────────
// 11. The button is unavailable while the clear is in flight
//
// The in-flight window is only observable from the test side by holding the
// response: route.fetch() lets the real server do the delete, and the page keeps
// waiting because the answer has not been handed back. Nothing inside the feature
// is stubbed — the request, the use case and the store all run for real, and the
// held response is the store's own answer, delivered late.
//
// The call is told apart from its neighbours by its argument list, the same way
// today-counted-entry.spec.ts tells the saves apart: clearTodayAction is the only
// POST to /today whose second argument is the date string — getTodayExercisesAction
// sends a weekday number there, the saves send four arguments, the pre-fill one.
// ─────────────────────────────────────────────────────────────────────────────

test('CLEAR TODAY is disabled and marked busy while the clear is in flight, and lands with the announcement when the answer arrives', async ({
  page,
}) => {
  const clock = readClock()
  const bench = seedExerciseScheduledToday(BRUNO, 'Bench Press', clock.weekday)
  seedSession(BRUNO, bench, clock.today, [{ weight: 100, reps: 5, count: 3 }])

  await openTodaysBattle(page)
  await expectCardLines(page, bench, [{ weight: '100', reps: '5', count: '3' }])

  const origin = new URL(BASE_URL).origin
  const matcher = (url: URL) => url.origin === origin && url.pathname === '/today'

  let held: { route: Route; response: APIResponse } | null = null
  // Read through a function: the assignment happens inside the route handler's
  // closure, and a direct read would be control-flow-narrowed to the initializer.
  const heldClear = (): { route: Route; response: APIResponse } | null => held

  const handler = async (route: Route): Promise<void> => {
    const request = route.request()
    if (request.method() !== 'POST') {
      await route.continue()
      return
    }

    let args: unknown = null
    try {
      args = JSON.parse(request.postData() ?? 'null')
    } catch {
      args = null
    }

    const isClear =
      Array.isArray(args) && args.length === 2 && typeof args[1] === 'string'
    if (!isClear) {
      await route.continue()
      return
    }

    // The server has now done the delete; the page has not heard about it.
    held = { route, response: await route.fetch() }
  }

  await page.route(matcher, handler)
  try {
    await pressClearToday(page)

    await expect
      .poll(() => heldClear() !== null, { message: 'the clear request never left the page' })
      .toBe(true)

    const hold = heldClear()
    if (hold === null) throw new Error('the held clear must exist for the release below')

    await expect(clearButton(page)).toBeDisabled()
    await expect(clearButton(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(clearButton(page)).toHaveAttribute('aria-busy', 'true')

    // The cards keep their rows for the whole window — the clear only lands on
    // screen when the answer does.
    await expectCardLines(page, bench, [{ weight: '100', reps: '5', count: '3' }])

    await hold.route.fulfill({ response: hold.response })

    await expect(page.locator('[data-id="clear-today-announcement"]')).toHaveText(
      'Cleared 1 session for today.',
    )
    await expectCardLines(page, bench, [])
    await expect(clearButton(page)).toBeEnabled()
    expect(sessionsFor(BRUNO, clock.today), 'the in-flight clear deleted the day').toBe(0)
  } finally {
    await page.unroute(matcher, handler)
  }
})
