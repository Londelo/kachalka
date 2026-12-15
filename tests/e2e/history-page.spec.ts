import { test, expect, type Locator, type Page } from '@playwright/test'

import { ensureSchema, openE2eDatabase, wipeE2eData } from '../harness/e2e-database'
import { getE2eBaseUrl } from './e2e-config'
import { loginAsBruno } from './helpers'

const BASE_URL = getE2eBaseUrl()

const db = openE2eDatabase()
ensureSchema(db, process.cwd())

wipeE2eData(db)
db.exec('DELETE FROM sqlite_sequence')

function createExercises(names: string[]): number[] {
  const stmt = db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, ?)')
  const ids: number[] = []
  for (const name of names) {
    const result = stmt.run(name, 1)
    ids.push(Number(result.lastInsertRowid))
  }
  return ids
}

function assignExercise(exerciseId: number, dayOfWeek: number): void {
  db.prepare(
    'INSERT INTO user_routines (user_id, exercise_id, day_of_week) VALUES (?, ?, ?)',
  ).run(1, exerciseId, dayOfWeek)
}

type WorkoutLine = { id?: string; reps: number; weight: number; count?: number }

// 'production' stores the column the way repo create()/update() do — JSON.stringify before
// Drizzle's text('sets', { mode: 'json' }) stringifies again — so the row lands double-encoded
// and the read path parses it back once. 'legacy' is the single-encoded shape older rows hold.
function createWorkoutLog(
  exerciseId: number,
  date: string,
  sets: WorkoutLine[],
  storage: 'production' | 'legacy' = 'legacy',
): void {
  const stmt = db.prepare(
    'INSERT INTO workout_logs (user_id, exercise_id, date, sets) VALUES (?, ?, ?, ?)',
  )
  const jsonSets = JSON.stringify(sets)
  stmt.run(1, exerciseId, date, storage === 'production' ? JSON.stringify(jsonSets) : jsonSets)
}

// Narrower than wipeE2eData: this spec owns one commander. cleared_days must go before
// users — its foreign key is ON DELETE no action, so a surviving marker refuses the delete.
function cleanupBruno(): void {
  db.prepare('DELETE FROM workout_logs WHERE user_id = ?').run(1)
  db.prepare('DELETE FROM user_routines WHERE user_id = ?').run(1)
  db.prepare('DELETE FROM exercises WHERE user_id = ?').run(1)
  db.prepare('DELETE FROM cleared_days WHERE user_id = ?').run(1)
  db.prepare('DELETE FROM users WHERE id = ?').run(1)
  db.exec('DELETE FROM sqlite_sequence')
}

test.beforeEach(async ({ page }) => {
  ensureSchema(db, process.cwd())
  db.prepare('INSERT OR REPLACE INTO users (id, name, is_active) VALUES (1, ?, ?)').run('Bruno', 1)
  db.exec('DELETE FROM sqlite_sequence')
})

test.afterEach(() => {
  cleanupBruno()
})

// ──────────────────────────────────────────────
// Basic page rendering
// ──────────────────────────────────────────────

test('renders header and subtitle for authenticated user', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })
  await expect(page.getByText('CAMPAIGN HISTORY & PERFORMANCE DATA')).toBeVisible({ timeout: 10000 })
})

test('redirects to home when no user cookie', async ({ page }) => {
  await page.goto(`${BASE_URL}/history`)
  // Without a user cookie, the page client redirects to /
  // The history page should never render
  await expect(page.locator('#history-page')).not.toBeVisible({ timeout: 5000 })
})

// ──────────────────────────────────────────────
// History list with seed data
// ──────────────────────────────────────────────

test('history list displays when workout data exists', async ({ page }) => {
  // Create data
  const [exerciseId] = createExercises(['Barbell Curl'])
  assignExercise(exerciseId, 0) // Monday
  createWorkoutLog(exerciseId, '2026-06-15', [
    { reps: 10, weight: 100 },
    { reps: 10, weight: 125 },
  ])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  // Session card should be visible
  await expect(page.locator('#history-date-2026-06-15')).toBeVisible()
})

test('multiple sessions display newest first', async ({ page }) => {
  const [exerciseId] = createExercises(['Squat'])
  assignExercise(exerciseId, 2) // Wednesday
  createWorkoutLog(exerciseId, '2026-05-20', [{ reps: 5, weight: 200 }])
  createWorkoutLog(exerciseId, '2026-06-03', [{ reps: 5, weight: 225 }])
  createWorkoutLog(exerciseId, '2026-06-17', [{ reps: 5, weight: 250 }])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  // All three session cards should exist
  await expect(page.locator('#history-date-2026-05-20')).toBeVisible()
  await expect(page.locator('#history-date-2026-06-03')).toBeVisible()
  await expect(page.locator('#history-date-2026-06-17')).toBeVisible()

  // Verify order: newest first (DOM order)
  const dates = await page.locator('[id^="history-date-"]').all()
  const dateIds = await Promise.all(dates.map((d) => d.getAttribute('id')))
  const extracted = dateIds.map((id) => id?.replace('history-date-', '')).filter(Boolean) as string[]
  // Should be sorted descending
  for (let i = 1; i < extracted.length; i++) {
    expect(extracted[i - 1]! > extracted[i]!).toBe(true)
  }
})

test('exercise rows display correct name, set count, and max weight', async ({ page }) => {
  const [pullUpId, curlId, deadliftId] = createExercises(['Pull-Up', 'Barbell Curl', 'Deadlift'])
  assignExercise(pullUpId, 4) // Friday
  assignExercise(curlId, 0) // Monday
  assignExercise(deadliftId, 2) // Wednesday

  createWorkoutLog(pullUpId, '2026-06-19', [
    { reps: 8, weight: 50 },
    { reps: 8, weight: 55 },
    { reps: 8, weight: 60 },
  ])
  createWorkoutLog(curlId, '2026-06-22', [
    { reps: 10, weight: 45 },
    { reps: 10, weight: 50 },
    { reps: 10, weight: 55 },
  ])
  createWorkoutLog(deadliftId, '2026-06-10', [
    { reps: 5, weight: 135 },
    { reps: 5, weight: 185 },
    { reps: 3, weight: 225 },
  ])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  // Exercise names
  await expect(page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Pull-Up' })).toContainText('Pull-Up')
  await expect(page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Barbell Curl' })).toContainText('Barbell Curl')
  await expect(page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Deadlift' })).toContainText('Deadlift')

  // Set counts
  await expect(page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Pull-Up' })).toContainText('3')
  await expect(page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Barbell Curl' })).toContainText('3')
  await expect(page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Deadlift' })).toContainText('3')

  // Max weights
  await expect(page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Pull-Up' })).toContainText('60')
  await expect(page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Barbell Curl' })).toContainText('55')
  await expect(page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Deadlift' })).toContainText('225')
})

test('aggregate metrics show correct volume for session', async ({ page }) => {
  const [exerciseId1, exerciseId2] = createExercises(['Bench Press', 'Overhead Press'])
  assignExercise(exerciseId1, 0)
  assignExercise(exerciseId2, 0)

  // Bench Press: 3 sets of 10@100 = 300 volume
  createWorkoutLog(exerciseId1, '2026-06-08', [
    { reps: 10, weight: 100 },
    { reps: 10, weight: 100 },
    { reps: 10, weight: 100 },
  ])
  // Overhead Press: 3 sets of 8@65 = 156 volume
  createWorkoutLog(exerciseId2, '2026-06-08', [
    { reps: 8, weight: 65 },
    { reps: 8, weight: 65 },
    { reps: 8, weight: 65 },
  ])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  const sessionCard = page.locator('#history-date-2026-06-08')
  // Bench Press: 3 sets * 10 reps * 100 weight = 3000 volume
  // Overhead Press: 3 sets * 8 reps * 65 weight = 1560 volume
  // Total volume = 3000 + 1560 = 4560
  // Total sets = 3 + 3 = 6
  // Total reps = 30 + 24 = 54
  // Target the aggregate metric blocks (dark bg p-3 divs at bottom of session card)
  const metricBlocks = sessionCard.locator('[class*="bg-on-surface"][class*="p-3"]')
  await expect(metricBlocks.nth(0).locator('p').nth(1)).toHaveText('4,560')
  await expect(metricBlocks.nth(1).locator('p').nth(1)).toHaveText('6')
  await expect(metricBlocks.nth(2).locator('p').nth(1)).toHaveText('54')
})

// ──────────────────────────────────────────────
// Set detail modal
// ──────────────────────────────────────────────

test('modal opens, displays exercise name, and shows set details', async ({ page }) => {
  const [squatId, rowId, pullUpId] = createExercises(['Squat', 'Barbell Row', 'Pull-Up'])
  assignExercise(squatId, 4)
  assignExercise(rowId, 2)
  assignExercise(pullUpId, 0)

  createWorkoutLog(squatId, '2026-06-16', [
    { reps: 5, weight: 200 },
    { reps: 5, weight: 225 },
  ])
  createWorkoutLog(rowId, '2026-06-11', [
    { reps: 10, weight: 135 },
    { reps: 8, weight: 145 },
  ])
  createWorkoutLog(pullUpId, '2026-06-01', [
    { reps: 10, weight: 0 },
    { reps: 8, weight: 25 },
    { reps: 6, weight: 45 },
  ])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  // Open modal by clicking Pull-Up exercise button
  await page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Pull-Up' }).click()

  // Modal opens and shows exercise name in header
  await expect(page.locator('#history-set-detail-modal')).toBeVisible()
  await expect(page.locator('#history-set-detail-modal')).toContainText('Pull-Up')

  // Modal shows individual set details (set numbers, weights, reps)
  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toContainText('SET:')
  await expect(modal).toContainText('0')
  await expect(modal).toContainText('25')
  await expect(modal).toContainText('45')
  await expect(modal).toContainText('10')
  await expect(modal).toContainText('8')
  await expect(modal).toContainText('6')
})

test('modal shows exercise summary (volume, sets, max)', async ({ page }) => {
  const [exerciseId] = createExercises(['Deadlift'])
  assignExercise(exerciseId, 4)
  createWorkoutLog(exerciseId, '2026-06-20', [
    { reps: 5, weight: 185 },
    { reps: 5, weight: 225 },
    { reps: 3, weight: 275 },
  ])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  await page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Deadlift' }).click()

  const modal = page.locator('#history-set-detail-modal')
  // Volume = 5*185 + 5*225 + 3*275 = 925 + 1125 + 825 = 2,875
  const volumeBlock = modal.locator('p').filter({ hasText: 'VOLUME' }).locator('..')
  await expect(volumeBlock.locator('p').nth(1)).toHaveText('2,875')
  // Sets = 3
  const setsBlock = modal.locator('p').filter({ hasText: 'SETS' }).locator('..')
  await expect(setsBlock.locator('p').nth(1)).toHaveText('3')
  // Max LB = 275
  await expect(modalMaxLb(modal)).toHaveText('275')
})

test('modal closes via backdrop click and CLOSE button', async ({ page }) => {
  const [pressId, curlId] = createExercises(['Bench Press', 'Barbell Curl'])
  assignExercise(pressId, 0)
  assignExercise(curlId, 4)

  createWorkoutLog(pressId, '2026-06-09', [{ reps: 5, weight: 185 }])
  createWorkoutLog(curlId, '2026-06-14', [
    { reps: 8, weight: 95 },
    { reps: 8, weight: 100 },
  ])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  // Close via backdrop click
  await page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Bench Press' }).click()
  await expect(page.locator('#history-set-detail-modal')).toBeVisible()
  await page.locator('#history-set-detail-modal').click({ position: { x: 0, y: 0 } })
  await expect(page.locator('#history-set-detail-modal')).not.toBeVisible()

  // Close via CLOSE button
  await page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Barbell Curl' }).click()
  await expect(page.locator('#history-set-detail-modal')).toBeVisible()
  const modal = page.locator('#history-set-detail-modal')
  await modal.getByRole('button', { name: 'CLOSE', exact: true }).click()
  await expect(page.locator('#history-set-detail-modal')).not.toBeVisible()
})

test('empty state shows when no history', async ({ page }) => {
  // No workout logs created — only Bruno user exists
  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  // Empty state should be visible
  await expect(page.locator('#history-empty')).toBeVisible()
  await expect(page.getByText('NO WAR RECORDS FOUND')).toBeVisible()
})

// ──────────────────────────────────────────────
// Multiple exercises in same session
// ──────────────────────────────────────────────

test('multiple exercises in same session show as separate rows', async ({ page }) => {
  const [curlId, squatId] = createExercises(['Barbell Curl', 'Squat'])
  assignExercise(curlId, 0)
  assignExercise(squatId, 0)

  createWorkoutLog(curlId, '2026-06-22', [
    { reps: 12, weight: 35 },
    { reps: 12, weight: 40 },
  ])
  createWorkoutLog(squatId, '2026-06-22', [
    { reps: 5, weight: 135 },
    { reps: 5, weight: 155 },
    { reps: 5, weight: 175 },
  ])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  // Both exercise buttons should exist
  await expect(page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Barbell Curl' })).toBeVisible()
  await expect(page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Squat' })).toBeVisible()

  // Aggregate: volume = 3225, sets = 5, reps = 39
  // toLocaleString() formats 3225 as "3,225"
  const sessionCard = page.locator('#history-date-2026-06-22')
  // Target the aggregate metric blocks (bg-on-surface divs at bottom of session card)
  const metricBlocks = sessionCard.locator('[class*="bg-on-surface"][class*="p-3"]')
  await expect(metricBlocks.nth(0).locator('p').nth(1)).toHaveText('3,225')
  await expect(metricBlocks.nth(1).locator('p').nth(1)).toHaveText('5')
  await expect(metricBlocks.nth(2).locator('p').nth(1)).toHaveText('39')
})

// ──────────────────────────────────────────────
// Counted sets, read the way production stores them
// ──────────────────────────────────────────────

test('one line of three sets reads three sets, fifteen reps and 2,025 volume across the session card, the row and the modal', async ({ page }) => {
  const [exerciseId] = createExercises(['Deadlift'])
  assignExercise(exerciseId, 4) // Friday
  createWorkoutLog(
    exerciseId,
    '2026-06-20',
    [{ id: 's1', reps: 5, weight: 135, count: 3 }],
    'production',
  )

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  // One stored line, three sets: a reader counting array elements instead of counts
  // reports 1 set and 5 reps here, and 675 beside them.
  const sessionCard = page.locator('#history-date-2026-06-20')
  const metricBlocks = sessionCard.locator('[class*="bg-on-surface"][class*="p-3"]')
  await expect(metricBlocks.nth(0).locator('p').nth(1)).toHaveText('2,025')
  await expect(metricBlocks.nth(1).locator('p').nth(1)).toHaveText('3')
  await expect(metricBlocks.nth(2).locator('p').nth(1)).toHaveText('15')

  const exerciseRow = page.locator('[id^="history-exercise-btn-"]').filter({ hasText: 'Deadlift' })
  await expect(
    exerciseRow.locator('p').filter({ hasText: /^SETS$/ }).locator('..').locator('p').first(),
  ).toHaveText('3')
  await expect(
    exerciseRow.locator('p').filter({ hasText: /^REPS$/ }).locator('..').locator('p').first(),
  ).toHaveText('15')

  await exerciseRow.click()

  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()
  await expect(modal.locator('p').filter({ hasText: /^VOLUME$/ }).locator('..').locator('p').nth(1)).toHaveText('2,025')
  await expect(modal.locator('p').filter({ hasText: /^SETS$/ }).locator('..').locator('p').nth(1)).toHaveText('3')
  await expect(modalMaxLb(modal)).toHaveText('135')
  await expect(modal.getByText('SET:')).toHaveCount(1)
  await expect(modal.getByText('REPS:')).toHaveCount(1)
})

// ──────────────────────────────────────────────
// Counted sets through the tallies and the modal set-count cell
// ──────────────────────────────────────────────

function dayFigure(page: Page, date: string, figure: 'volume' | 'sets' | 'reps') {
  return page.locator(`#history-date-${date}`).locator(`[data-id="history-total-${figure}"]`)
}

function exerciseRow(page: Page, name: string) {
  return page.locator('[id^="history-exercise-btn-"]').filter({ hasText: name })
}

function rowFigure(row: Locator, figure: 'sets' | 'reps' | 'max-weight') {
  return row.locator(`[data-id^="history-exercise-${figure}-"]`)
}

// VOLUME keeps its positional read: the modal's VOLUME <p> carries no data-id
// (src/app/history/HistoryPageClient.tsx:297) and this tier may not add one. MAX LB does have
// one, at :314, so it reads through that instead.
function modalFigure(modal: Locator, label: 'VOLUME') {
  return modal.locator('p').filter({ hasText: new RegExp(`^${label}$`) }).locator('..').locator('p').nth(1)
}

function modalMaxLb(modal: Locator) {
  return modal.locator('[data-id="history-modal-max-lb"]')
}

// The set-count cell holds its label span and its figure span in one text content, so the
// figure is whatever survives once the leading label is excluded. Anchoring the match on
// "no digit before the figure" pins the figure itself: a cell reporting 12, 20 or 21 fails an
// expectation of 2, which a bare contains-the-numeral check would let through. The label word
// stays out of the match — ticket 4.13 deleted the fourth count cell and pinned the count to
// the SET cell, so which label the cell wears is not this assertion's promise.
function expectModalSetCount(modal: Locator, idx: number, figure: string) {
  return expect(
    modal.locator(`[data-id="history-modal-set-count-${idx}"]`),
  ).toHaveText(new RegExp(`^[^\\d]*${figure}$`))
}

// The base suite's counted fixture is one line on one exercise, so every figure on that
// screen is the same number three times over and no assertion can tell a per-log reading
// from a per-day one. This fixture is the pair that separates them: two counted logs on
// one day, deliberately different in count, reps and weight.
test('two counted lines logged the same day keep their own row figures and their own modal summary', async ({
  page,
}) => {
  const [deadliftId, pressId] = createExercises(['Deadlift', 'Overhead Press'])
  assignExercise(deadliftId, 4) // Friday
  assignExercise(pressId, 4) // Friday
  createWorkoutLog(deadliftId, '2026-07-03', [{ id: 's1', reps: 5, weight: 135, count: 3 }], 'production')
  createWorkoutLog(pressId, '2026-07-03', [{ id: 's1', reps: 8, weight: 95, count: 2 }], 'production')

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  // The day block is the only place the two lines may meet: 3 + 2 sets, 15 + 16 reps,
  // 2,025 + 1,520 volume.
  await expect(dayFigure(page, '2026-07-03', 'volume')).toHaveText('3,545')
  await expect(dayFigure(page, '2026-07-03', 'sets')).toHaveText('5')
  await expect(dayFigure(page, '2026-07-03', 'reps')).toHaveText('31')

  // Each row carries its own log's figures. A row reading the day tally — or either
  // other log's — answers 5 sets and 31 reps here, and the single-line base fixture
  // cannot see that, because there the two agree.
  const deadlift = exerciseRow(page, 'Deadlift')
  await expect(rowFigure(deadlift, 'sets')).toHaveText('3')
  await expect(rowFigure(deadlift, 'reps')).toHaveText('15')

  const press = exerciseRow(page, 'Overhead Press')
  await expect(rowFigure(press, 'sets')).toHaveText('2')
  // A reader counting array elements instead of counts reports 8 here, not 16.
  await expect(rowFigure(press, 'reps')).toHaveText('16')

  // The modal opens over the pressed log alone: one stored line is one row however many
  // sets that line stands for, and the summary bar reads that log's 2 sets and 1,520 lb,
  // not the day's 5 and 3,545.
  await press.click()
  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()

  await expect(modal.locator('[data-id="history-modal-set-row-0"]')).toBeVisible()
  await expect(modal.locator('[data-id="history-modal-set-row-1"]')).toHaveCount(0)
  await expectModalSetCount(modal, 0, '2')
  await expect(modal.locator('[data-id="history-modal-sets"]')).toHaveText('2')
  await expect(modalFigure(modal, 'VOLUME')).toHaveText('1,520')
})

test('a day holding one legacy line and one counted line tallies four sets, twenty-five reps and 3,025 volume', async ({
  page,
}) => {
  const [legacyId, countedId] = createExercises(['Bench Press', 'Back Squat'])
  assignExercise(legacyId, 0)
  assignExercise(countedId, 0)
  createWorkoutLog(legacyId, '2026-07-04', [{ reps: 10, weight: 100 }])
  createWorkoutLog(countedId, '2026-07-04', [{ id: 's1', reps: 5, weight: 135, count: 3 }], 'production')

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  // A tally still counting array elements reports 2 sets, 15 reps and 2,025 here.
  await expect(dayFigure(page, '2026-07-04', 'sets')).toHaveText('4')
  await expect(dayFigure(page, '2026-07-04', 'reps')).toHaveText('25')
  await expect(dayFigure(page, '2026-07-04', 'volume')).toHaveText('3,025')
})

test('two differing counted lines arrive as two modal rows carrying counts 3 and 2 and five sets', async ({
  page,
}) => {
  const [exerciseId] = createExercises(['Front Squat'])
  assignExercise(exerciseId, 1)
  createWorkoutLog(
    exerciseId,
    '2026-07-05',
    [
      { id: 's1', reps: 5, weight: 135, count: 3 },
      { id: 's2', reps: 5, weight: 155, count: 2 },
    ],
    'production',
  )

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  const row = exerciseRow(page, 'Front Squat')
  await row.click()
  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()

  await expect(modal.locator('[data-id="history-modal-set-row-0"]')).toBeVisible()
  await expect(modal.locator('[data-id="history-modal-set-row-1"]')).toBeVisible()
  await expect(modal.locator('[data-id="history-modal-set-row-2"]')).toHaveCount(0)
  await expectModalSetCount(modal, 0, '3')
  await expectModalSetCount(modal, 1, '2')
  await expect(modal.locator('[data-id="history-modal-sets"]')).toHaveText('5')

  await expect(dayFigure(page, '2026-07-05', 'reps')).toHaveText('25')
})

test('a counted line of five sets at 200 lb reports the same intensity as the single effort it stands for', async ({
  page,
}) => {
  const [exerciseId] = createExercises(['Overhead Press'])
  assignExercise(exerciseId, 2)
  createWorkoutLog(exerciseId, '2026-07-06', [{ id: 's1', reps: 5, weight: 200, count: 5 }], 'production')

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  const row = exerciseRow(page, 'Overhead Press')
  await expect(rowFigure(row, 'max-weight')).toHaveText('200')

  await row.click()
  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()
  await expect(modalMaxLb(modal)).toHaveText('200')
})

test('the same effort stored as five legacy lines reports the same 200 lb intensity as one counted line', async ({
  page,
}) => {
  const [exerciseId] = createExercises(['Overhead Press'])
  assignExercise(exerciseId, 2)
  createWorkoutLog(exerciseId, '2026-07-07', [
    { id: 's1', reps: 5, weight: 200 },
    { id: 's2', reps: 5, weight: 200 },
    { id: 's3', reps: 5, weight: 200 },
    { id: 's4', reps: 5, weight: 200 },
    { id: 's5', reps: 5, weight: 200 },
  ])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  const row = exerciseRow(page, 'Overhead Press')
  await expect(rowFigure(row, 'max-weight')).toHaveText('200')

  await row.click()
  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()
  await expect(modalMaxLb(modal)).toHaveText('200')
})

test('a legacy line with no count key renders its set cell reading 1 rather than blank', async ({ page }) => {
  const [exerciseId] = createExercises(['Pull-Up'])
  assignExercise(exerciseId, 0)
  createWorkoutLog(exerciseId, '2026-07-08', [{ reps: 8, weight: 60 }])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  await exerciseRow(page, 'Pull-Up').click()
  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()

  // A blank cell, an undefined figure and an empty count all fail this: none leaves the
  // cell's text ending in the digit 1.
  await expectModalSetCount(modal, 0, '1')
})

test('the modal opens and closes over a log whose line carries a count, by CLOSE and by backdrop', async ({
  page,
}) => {
  const [exerciseId] = createExercises(['Deadlift'])
  assignExercise(exerciseId, 4)
  createWorkoutLog(exerciseId, '2026-07-09', [{ id: 's1', reps: 5, weight: 135, count: 3 }], 'production')

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  const modal = page.locator('#history-set-detail-modal')

  await exerciseRow(page, 'Deadlift').click()
  await expect(modal).toBeVisible()
  await modal.getByRole('button', { name: 'CLOSE', exact: true }).click()
  await expect(modal).not.toBeVisible()

  await exerciseRow(page, 'Deadlift').click()
  await expect(modal).toBeVisible()
  await modal.click({ position: { x: 0, y: 0 } })
  await expect(modal).not.toBeVisible()
})

// ──────────────────────────────────────────────
// The rebuilt screen: what only a rendered page can show
// ──────────────────────────────────────────────

// The list badge and the dialog badge are the same piece over the same date string, so a
// rebuild that gave one of them a different size shows up here as two different boxes.
test('the session card badge and the dialog badge compute the same size', async ({ page }) => {
  const [exerciseId] = createExercises(['Bench Press'])
  assignExercise(exerciseId, 0)
  createWorkoutLog(exerciseId, '2026-06-16', [{ reps: 5, weight: 185 }])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  // The only bg-primary element inside the session card is the date badge — the aggregate
  // blocks are bg-on-surface and the exercise rows bg-surface.
  const listBadge = page.locator('#history-date-2026-06-16 [class*="bg-primary"]')
  await expect(listBadge).toHaveCount(1)

  await exerciseRow(page, 'Bench Press').click()
  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()
  // The CLOSE button is also bg-primary; the date filter keeps the badge.
  const dialogBadge = modal.locator('[class*="bg-primary"]').filter({ hasText: '2026' })
  await expect(dialogBadge).toHaveCount(1)

  const listBox = await listBadge.boundingBox()
  const dialogBox = await dialogBadge.boundingBox()
  expect(listBox).not.toBeNull()
  expect(dialogBox).not.toBeNull()
  expect(dialogBox!.width).toBe(listBox!.width)
  expect(dialogBox!.height).toBe(listBox!.height)
})

// The session card sits on the Surface piece (border-4) and the exercise row nested inside
// it on the secondary Button (border-2). A rebuild that flattened the two weights to one
// answers the same number twice here.
test('the session card carries the heavier border weight and the nested exercise row the lighter one', async ({
  page,
}) => {
  const [exerciseId] = createExercises(['Squat'])
  assignExercise(exerciseId, 2)
  createWorkoutLog(exerciseId, '2026-06-17', [{ reps: 5, weight: 225 }])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  const sessionCard = page.locator('#history-date-2026-06-17 > div')
  await expect(sessionCard).toBeVisible()
  const cardBorder = await sessionCard.evaluate((el) => getComputedStyle(el).borderTopWidth)
  expect(cardBorder).toBe('4px')

  const row = exerciseRow(page, 'Squat')
  const rowBorder = await row.evaluate((el) => getComputedStyle(el).borderTopWidth)
  expect(rowBorder).toBe('2px')
})

// The dialog's set cells are read-only: underlined on the bottom edge, no box on the other
// three. A cell that grew side or top borders — or lost its underline — fails one of these.
test('the dialog set cells are underlined and carry no box', async ({ page }) => {
  const [exerciseId] = createExercises(['Deadlift'])
  assignExercise(exerciseId, 4)
  createWorkoutLog(exerciseId, '2026-06-20', [
    { reps: 5, weight: 135 },
    { reps: 5, weight: 155 },
  ])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  await exerciseRow(page, 'Deadlift').click()
  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()

  const cell = modal.locator('[data-id="history-modal-set-row-0"] [role="cell"]').first()
  await expect(cell).toBeVisible()
  const edges = await cell.evaluate((el) => {
    const cs = getComputedStyle(el)
    return {
      bottom: cs.borderBottomWidth,
      top: cs.borderTopWidth,
      left: cs.borderLeftWidth,
      right: cs.borderRightWidth,
    }
  })
  expect(edges.bottom).toBe('4px')
  expect(edges.top).toBe('0px')
  expect(edges.left).toBe('0px')
  expect(edges.right).toBe('0px')
})

// The consolidation's negative half: the overlay keeps the three attributes it has always
// lacked. A rebuild that handed the dialog a role, aria-modal or aria-label fails here.
test('the dialog overlay carries no role, no aria-modal and no aria-label', async ({ page }) => {
  const [exerciseId] = createExercises(['Pull-Up'])
  assignExercise(exerciseId, 0)
  createWorkoutLog(exerciseId, '2026-06-22', [{ reps: 8, weight: 25 }])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  await exerciseRow(page, 'Pull-Up').click()
  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()

  expect(await modal.getAttribute('role')).toBeNull()
  expect(await modal.getAttribute('aria-modal')).toBeNull()
  expect(await modal.getAttribute('aria-label')).toBeNull()
})

// The dismissal idiom is target-equality: only a click landing on the overlay itself closes.
// A click on a non-focusable child inside the panel must leave the dialog open — a rebuild
// that swapped in a whole-panel click handler closes it here.
test('a click on a non-focusable child inside the panel does not close the dialog', async ({
  page,
}) => {
  const [exerciseId] = createExercises(['Barbell Curl'])
  assignExercise(exerciseId, 4)
  createWorkoutLog(exerciseId, '2026-06-23', [
    { reps: 10, weight: 45 },
    { reps: 10, weight: 50 },
  ])

  await loginAsBruno(page)
  await page.goto(`${BASE_URL}/history`)
  await expect(page.getByRole('heading', { name: 'WAR LOGS' })).toBeVisible({ timeout: 10000 })

  await exerciseRow(page, 'Barbell Curl').click()
  const modal = page.locator('#history-set-detail-modal')
  await expect(modal).toBeVisible()

  // The exercise-name heading and a set cell are both plain, non-focusable children of the
  // panel; clicking either must not dismiss.
  await modal.locator('h3').click()
  await expect(modal).toBeVisible()
  await modal.locator('[role="cell"]').first().click()
  await expect(modal).toBeVisible()
})
