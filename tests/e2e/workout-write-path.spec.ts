import { test, expect } from '@playwright/test'
import type { Page, Request, Response } from '@playwright/test'

import { getTodayLocalDate, jsDayToAppIndex } from '@/shared/utils/date'

import { ensureSchema, openE2eDatabase, wipeE2eData } from '../harness/e2e-database'
import { getE2eBaseUrl } from './e2e-config'
import { loginAsUserId } from './helpers'

const BASE_URL = getE2eBaseUrl()

const db = openE2eDatabase()
ensureSchema(db, process.cwd())

// TWO CLOCKS — do not "simplify" one of these away.
//
// @/shared/utils/date carries two distinct day helpers: getTodayISO() formats the
// *UTC* calendar day (formatDate reads getUTCFullYear/getUTCMonth/getUTCDate) and
// getTodayLocalDate() formats the *local* one. Outside UTC they name different
// days for roughly a third of any 24 hours, so which one a read-back uses is a
// fact about the page, not a style choice.
//
// This page runs on the LOCAL clock at both ends: it renders the routine for the
// local weekday (jsDayToAppIndex(new Date().getDay())) and stamps every save with
// getTodayLocalDate() (src/app/today/page.tsx:472), and getTodayWorkoutsAction
// reads the pre-fill back on that same local day
// (src/features/workout/workout-server-actions.ts:86). So the routine rows below
// are seeded with the LOCAL weekday and every read-back asserts the LOCAL date.
// Both helpers come from @/shared/utils/date so this file can never drift from
// what the page does. No test here overrides timezoneId, so the browser's local
// day is the Node process's local day and these helpers stand in for the page's
// own honestly — the journey that pins the local-day choice across a real zone
// split, and goes red first if the page ever returns to getTodayISO(), is
// tests/e2e/today-counted-entry.spec.ts:654.
function routineDay(): number {
  return jsDayToAppIndex(new Date().getDay())
}

function storedDate(): string {
  return getTodayLocalDate()
}

// The stored column carries three fields, and `count` is the one this whole
// feature exists to add. A decoder that keeps two of the three makes every
// expectation in the file blind to it: the fold's summed count could be deleted
// from collapseSets and every read-back below would still match. So the count
// travels all the way into the asserted shape, and no journey below types the
// single value the absent-count fallback imitates (getSetCount reads a missing
// count as 1), which is what makes a dropped field observable rather than
// merely unasserted.
interface StoredSet {
  weight: number
  reps: number
  count: number
}

function parseSets(raw: unknown): StoredSet[] {
  let value = raw
  for (let depth = 0; depth < 3 && typeof value === 'string'; depth += 1) {
    value = JSON.parse(value)
  }

  if (!Array.isArray(value)) {
    throw new Error(
      `workout_logs.sets is not an array: typeof ${typeof value} / ${JSON.stringify(raw)}`,
    )
  }

  return (value as StoredSet[]).map((set) => ({
    weight: set.weight,
    reps: set.reps,
    count: set.count,
  }))
}

function rowsFor(exerciseId: number): { id: number; sets: unknown }[] {
  return db
    .prepare(
      'SELECT id, sets FROM workout_logs WHERE user_id = 1 AND exercise_id = ? AND date = ?',
    )
    .all(exerciseId, storedDate()) as { id: number; sets: unknown }[]
}

function storedSets(exerciseId: number): StoredSet[] | null {
  const rows = rowsFor(exerciseId)
  return rows.length === 0 ? null : parseSets(rows[0].sets)
}

function rawSetsJson(exerciseId: number): string | null {
  const rows = rowsFor(exerciseId)
  return rows.length === 0 ? null : String(rows[0].sets)
}

function seedExerciseScheduledToday(name: string): number {
  const exerciseId = Number(
    db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, 1)').run(name).lastInsertRowid,
  )
  db.prepare('INSERT INTO user_routines (user_id, exercise_id, day_of_week) VALUES (1, ?, ?)').run(
    exerciseId,
    routineDay(),
  )
  return exerciseId
}

function cardFor(page: Page, exerciseId: number) {
  return page.locator(`[data-id="exercise-card-${exerciseId}"]`)
}

// A row carries three fields — SET, LB, REPS — and their order is the page's
// business, not this file's. Each input's accessible name is the only selector
// that survives the page reordering them, so every field of a one-line card is
// reached by name. Never reach across cards.
//
// The accessible name names the exercise, not the line, so once a card holds
// two lines the name matches both and stops addressing anything. The fold
// journey is the one place here that gets there, and it addresses its rows by
// the draft id the shell keys them with — never by position, because the row a
// save collapses is the one that moves.
const weightInputOf = (page: Page, exerciseId: number, name: string) =>
  cardFor(page, exerciseId).getByLabel(`Weight in pounds for ${name}`)

const repsInputOf = (page: Page, exerciseId: number, name: string) =>
  cardFor(page, exerciseId).getByLabel(`Reps for ${name}`)

const countInputOf = (page: Page, exerciseId: number, name: string) =>
  cardFor(page, exerciseId).getByLabel(`Set count for ${name}`)

function addSetButtonOf(page: Page, exerciseId: number) {
  return page.locator(`[data-id="add-set-${exerciseId}"]`)
}

function rowIdsOf(page: Page, exerciseId: number) {
  return page.locator(`[data-id^="set-count-${exerciseId}-"]`)
}

function rowDraftIdsInOrderOf(page: Page, exerciseId: number): Promise<string[]> {
  return rowIdsOf(page, exerciseId).evaluateAll(
    (elements, prefix) =>
      elements.map((element) => (element.getAttribute('data-id') ?? '').slice(prefix.length)),
    `set-count-${exerciseId}-`,
  )
}

function fieldOfRow(
  page: Page,
  exerciseId: number,
  field: 'count' | 'weight' | 'reps',
  draftId: string,
) {
  const dataId = { count: 'set-count', weight: 'set-weight', reps: 'set-reps' }[field]
  return page.locator(`[data-id="${dataId}-${exerciseId}-${draftId}"]`)
}

// The card's error block is the ErrorState piece since the Today's Battle rebuild:
// a role=alert box carrying data-id card-error-<exerciseId>, where the hand-rolled
// markup this helper used to pin was a bare p.text-error. The piece's own data-id
// is the stable name — the same locator today-counted-entry.spec.ts reads.
function errorOf(page: Page, exerciseId: number) {
  return cardFor(page, exerciseId).locator(`[data-id="card-error-${exerciseId}"]`)
}

// ── the mount-effect pre-fill, and why every keystroke below waits for it ─────
//
// The mount effect runs `async function loadToday` (today/page.tsx:260, fired at
// :320), which awaits three server actions in a fixed order:
// copyTodaySessionsAction (:264), getTodayExercisesAction (:276) and
// getTodayWorkoutsAction (:280). The last answer is folded into a fresh Map and
// installed by the BARE setExerciseSets at :307. A bare set replaces the whole
// Map, so a keystroke typed before that line runs is discarded: until it lands
// getSets (:334) serves fallbackRows — the one createBlankSetDraft() built at
// :245 — and the replacement drops the entry the keystroke created. The debounced
// save (:467, DEBOUNCE_MS at :24) then reads the replaced Map at :418, finds the
// blank row the pre-fill installed, and selectSaveableDrafts (saveable-sets.ts:12,
// called at :421) drops it, so nothing is written. The server's own refusal,
// validateSet (workout-entity.ts:48-66), is never reached and the card stays
// silent: the case reads back `null` and looks like a broken write path when what
// broke was a keystroke. Under full-suite load, with a cold dev compile ahead of
// it, the window is wide enough to lose reproducibly.
//
// Nothing on the screen separates the two sides of that continuation — the
// response arriving and the Map being replaced are different instants, and with
// no log stored for today the pre-fill installs one blank draft per exercise
// (:303), the same row the card was already showing. The network is the only
// observable boundary. All three actions POST to /today and their Next-Action ids
// are per-build hashes, but their argument lists are not: copyTodaySessionsAction
// takes (userId), getTodayExercisesAction takes (userId, dayOfWeek) and
// getTodayWorkoutsAction takes (userId) alone (workout-server-actions.ts:123,:70,
// :88), and the arguments travel as the JSON request body. Arity therefore narrows
// the pre-fill to the two single-argument calls, and the mount effect awaits them
// in a fixed order — the copy before the two-argument exercises call, the workouts
// call after it — so position settles which one it is.

const BRUNO_USER_ID = 1

interface SentSave {
  exerciseId: number
  date: string
  sets: StoredSet[]
}

// One ordered record of every server action the page posted, with the answer it
// got back. The order is the payload: it is what tells the pre-fill apart from
// the same-arity copy call ahead of it. The response travels with the call
// because a pre-fill that 500'd is a delivered pre-fill, and the only way to
// tell that from one that never arrived is to have kept the status.
interface PostedCall {
  request: Request
  args: unknown[]
  response: Response | null
}

interface TodaySession {
  page: Page
  userId: number
  saves: SentSave[]
  calls: PostedCall[]
}

function actionArgsOf(request: Request): unknown[] | null {
  if (request.method() !== 'POST') return null

  const body = request.postData()
  if (body === null) return null

  try {
    const args: unknown = JSON.parse(body)
    return Array.isArray(args) ? args : null
  } catch {
    return null
  }
}

function isWorkoutsPrefill(call: PostedCall, userId: number): boolean {
  return call.args.length === 1 && call.args[0] === userId
}

// copyTodaySessionsAction(userId) is a single-argument call carrying the same id,
// so arity alone cannot name the pre-fill. Order can: the mount effect awaits the
// copy BEFORE the two-argument exercises call and the workouts call AFTER it, so
// the pre-fill is this commander's one-argument call landing after the first
// two-argument one.
function workoutsPrefillOf(calls: PostedCall[], userId: number): PostedCall | null {
  const exercisesAt = calls.findIndex(
    (call) => call.args.length === 2 && call.args[0] === userId,
  )
  if (exercisesAt === -1) return null

  return calls.slice(exercisesAt + 1).find((call) => isWorkoutsPrefill(call, userId)) ?? null
}

function saveOf(request: Request, userId: number): SentSave | null {
  const args = actionArgsOf(request)
  if (args === null || args.length !== 4) return null

  const [senderId, exerciseId, date, sets] = args
  if (senderId !== userId) return null
  if (typeof exerciseId !== 'number' || typeof date !== 'string' || !Array.isArray(sets)) {
    return null
  }

  // The wire carries the lines as typed, before the server folds them, so this
  // decoder keeps the count too — and keeps it per line, which is the only way
  // the fold in logWorkoutUseCase can be told apart from a save that never
  // summed anything.
  return {
    exerciseId,
    date,
    sets: (sets as StoredSet[]).map((set) => ({
      weight: set.weight,
      reps: set.reps,
      count: set.count,
    })),
  }
}

async function signInAs(page: Page, userId: number): Promise<TodaySession> {
  await loginAsUserId(page, userId)

  // Without this cookie debouncedSave bails out at today/page.tsx:298 and nothing
  // is ever written — every case below would then pass vacuously. Exactly one
  // saved choice and it is this commander's: the page is being asked to identify
  // itself to the server the way a person who picked themselves does, not left
  // anonymous and bounced (tests/e2e/unidentified-commander-bounce.spec.ts).
  const saved = (await page.context().cookies(BASE_URL))
    .filter((cookie) => cookie.name === 'kachalka.userId')
    .map((cookie) => cookie.value)
  expect(saved, 'the browser must hold exactly one saved choice').toHaveLength(1)
  expect(saved[0], 'the saved choice must be this commander, not the seeded one').toBe(
    String(userId),
  )

  const session: TodaySession = { page, userId, saves: [], calls: [] }

  // Both listeners are armed before the navigation: the mount effect fires the
  // pre-fill the moment the page hydrates, so a listener armed after goto can
  // already have missed the one response everything below waits on. Calls are
  // recorded whatever id they carry — a save that went out under the wrong
  // commander is exactly the thing a journey has to be able to see.
  page.on('request', (request) => {
    const args = actionArgsOf(request)
    if (args === null) return

    session.calls.push({ request, args, response: null })

    const save = saveOf(request, userId)
    if (save !== null) session.saves.push(save)
  })
  page.on('response', (response) => {
    const call = session.calls.find((entry) => entry.request === response.request())
    if (call !== undefined) call.response = response
  })

  await page.goto(`${BASE_URL}/today`)

  return session
}

async function signInAsBruno(page: Page): Promise<TodaySession> {
  return signInAs(page, BRUNO_USER_ID)
}

// A macrotask round trip through the renderer's main thread. The response
// arriving is only the network half of the pre-fill — the bare setExerciseSets at
// :236 runs in the page's own .then, after the body is read on that thread — and
// this puts every continuation already queued there ahead of the next keystroke.
// It is a drain, not a sleep: it has no duration to tune, and it cannot mask a
// slow save, because awaitStoredSets still owns that window.
function drainPageMainThread(page: Page): Promise<unknown> {
  return page.evaluate(
    () => new Promise<void>((resolve) => setTimeout(() => setTimeout(resolve, 0), 0)),
  )
}

async function awaitMountPrefill(session: TodaySession): Promise<void> {
  await expect
    .poll(
      () => {
        const prefill = workoutsPrefillOf(session.calls, session.userId)
        return prefill !== null && prefill.response !== null ? 1 : 0
      },
      {
        message:
          'the mount effect never delivered getTodayWorkoutsAction after ' +
          'getTodayExercisesAction, so the bare setExerciseSets at today/page.tsx:236 is still ' +
          'unapplied and a keystroke typed now would be silently discarded',
      },
    )
    .toBe(1)

  const prefill = workoutsPrefillOf(session.calls, session.userId) as PostedCall
  expect(prefill.response?.status(), 'getTodayWorkoutsAction must answer').toBe(200)

  await drainPageMainThread(session.page)
}

function savingIndicatorOf(page: Page, exerciseId: number) {
  return cardFor(page, exerciseId).getByText('SAVING...', { exact: true })
}

async function awaitQuietCard(
  session: TodaySession,
  exerciseId: number,
  exerciseName: string,
): Promise<void> {
  const { page } = session
  await expect(cardFor(page, exerciseId)).toBeVisible()
  await expect(weightInputOf(page, exerciseId, exerciseName)).toBeAttached()
  await expect(savingIndicatorOf(page, exerciseId)).toHaveCount(0)
}

async function typeFirstSet(
  session: TodaySession,
  exerciseId: number,
  exerciseName: string,
  weight: number,
  reps: number,
  count: number,
): Promise<void> {
  const { page } = session

  await awaitMountPrefill(session)
  await awaitQuietCard(session, exerciseId, exerciseName)

  await weightInputOf(page, exerciseId, exerciseName).fill(String(weight))
  await expect(weightInputOf(page, exerciseId, exerciseName)).toHaveValue(String(weight))

  await repsInputOf(page, exerciseId, exerciseName).fill(String(reps))
  await expect(repsInputOf(page, exerciseId, exerciseName)).toHaveValue(String(reps))

  // A row is only saveable once every field parses (saveable-sets.ts:16-29), so
  // the count is part of the keystroke, not decoration: leave it blank and the
  // card refuses the line and no request is ever sent.
  //
  // Every caller therefore passes a count rather than letting the field fall
  // back, and no caller passes 1: getSetCount reads an absent count as 1, so a
  // journey typed at 1 cannot tell the field it typed from the field that was
  // never stored at all.
  await countInputOf(page, exerciseId, exerciseName).fill(String(count))
  await expect(countInputOf(page, exerciseId, exerciseName)).toHaveValue(String(count))

  // The weight is re-read after the last keystroke because the failure this file
  // exists to keep honest once looked like a missing row and was in fact a lost
  // keystroke: a pre-fill landing between the fills silently reverted the
  // weight to defaultSet()'s 0. Asserting it here names that at the keystroke
  // instead of 15 seconds later as `Received: null`.
  await expect(weightInputOf(page, exerciseId, exerciseName)).toHaveValue(String(weight))
}

async function changeWeight(
  session: TodaySession,
  exerciseId: number,
  exerciseName: string,
  weight: number,
): Promise<void> {
  const { page } = session

  await awaitMountPrefill(session)
  await awaitQuietCard(session, exerciseId, exerciseName)

  await weightInputOf(page, exerciseId, exerciseName).fill(String(weight))
  await expect(weightInputOf(page, exerciseId, exerciseName)).toHaveValue(String(weight))
}

function savesFor(session: TodaySession, exerciseId: number): SentSave[] {
  return session.saves.filter((save) => save.exerciseId === exerciseId)
}

// The page hands the server the lines exactly as typed and takes the folded
// shape back from res.log.sets, so the wire and the column legitimately differ
// wherever typing produces lines the server collapses. Everywhere else they are
// the same value, and the default keeps those call sites asserting exactly what
// they asserted before the two were separated.
async function awaitStoredSets(
  session: TodaySession,
  exerciseId: number,
  expected: StoredSet[],
  expectedSent: StoredSet[] = expected,
): Promise<void> {
  await expect
    .poll(() => storedSets(exerciseId), {
      message: `the save never reached workout_logs for exercise ${exerciseId} on ${storedDate()}`,
    })
    .toEqual(expected)

  // The poll above inspects only the stored row, so "no save ever fired" and "a
  // save fired carrying something else" are the same failure there. Pin the
  // payload the page actually put on the wire: the row counts as this keystroke's
  // row only if the page sent this keystroke's sets.
  const last = savesFor(session, exerciseId).at(-1)
  expect(
    last,
    `no logWorkoutAction was ever sent for exercise ${exerciseId}, so the row in ` +
      `workout_logs for it on ${storedDate()} was not written by this keystroke`,
  ).toBeDefined()
  expect(last?.date, 'the save went to the date the page stores under').toBe(storedDate())
  expect(last?.sets, 'the lines that went on the wire are not the lines typed').toEqual(
    expectedSent,
  )
}

test.beforeEach(() => {
  ensureSchema(db, process.cwd())
  wipeE2eData(db)
  db.exec('DELETE FROM sqlite_sequence')
  db.prepare('INSERT OR REPLACE INTO users (id, name, is_active) VALUES (1, ?, ?)').run('Bruno', 1)
})

test('a typed set reaches the database through the surviving write path as exactly one row', async ({
  page,
}) => {
  const exerciseA = seedExerciseScheduledToday('Write Path Alpha')

  const session = await signInAsBruno(page)

  await expect(cardFor(page, exerciseA)).toBeVisible()
  await typeFirstSet(session, exerciseA, 'Write Path Alpha', 135, 5, 2)
  await awaitStoredSets(session, exerciseA, [{ weight: 135, reps: 5, count: 2 }])

  expect(rowsFor(exerciseA)).toHaveLength(1)
  expect(storedSets(exerciseA)).toEqual([{ weight: 135, reps: 5, count: 2 }])
})

test('a re-save replaces the row rather than appending a second one', async ({ page }) => {
  // Two whole DEBOUNCE_MS windows are in this journey — the save the first
  // keystroke arms and the save the re-typed weight arms — each one its own
  // expect.poll, on top of two mount pre-fill polls, two quiet-card waits, the
  // navigation and the fills. The suite default is one window's floor.
  test.setTimeout(60_000)

  const exerciseA = seedExerciseScheduledToday('Write Path Alpha')

  const session = await signInAsBruno(page)

  await expect(cardFor(page, exerciseA)).toBeVisible()
  await typeFirstSet(session, exerciseA, 'Write Path Alpha', 135, 5, 2)
  await awaitStoredSets(session, exerciseA, [{ weight: 135, reps: 5, count: 2 }])

  // Only the weight is retyped, so the count the update carries is the count the
  // first save left on the card: the upsert replacing the row must not be the
  // thing that decides what the surviving line's count reads as.
  await changeWeight(session, exerciseA, 'Write Path Alpha', 185)
  await awaitStoredSets(session, exerciseA, [{ weight: 185, reps: 5, count: 2 }])

  // The repository's update() survived the deletion: a second write to the same
  // (user, exercise, date) replaced the row instead of creating another one.
  expect(rowsFor(exerciseA)).toHaveLength(1)

  const raw = rawSetsJson(exerciseA) as string
  expect(raw).toContain('185')
  expect(raw).not.toContain('135')
})

test('a second exercise writes its own row and leaves the first untouched', async ({ page }) => {
  // Two whole DEBOUNCE_MS windows are in this journey, one per card, each its own
  // expect.poll — on top of two mount pre-fill polls, two quiet-card waits, two
  // card visibilities and six fills. The suite default is one window's floor.
  test.setTimeout(60_000)

  const exerciseA = seedExerciseScheduledToday('Write Path Alpha')
  const exerciseB = seedExerciseScheduledToday('Write Path Beta')

  const session = await signInAsBruno(page)

  await expect(cardFor(page, exerciseA)).toBeVisible()
  await expect(cardFor(page, exerciseB)).toBeVisible()

  // The two cards are typed different counts on purpose: one card's stored count
  // coming back as the other card's is the shape of a per-exercise mix-up, and
  // identical counts on both cards could never show it.
  await typeFirstSet(session, exerciseA, 'Write Path Alpha', 135, 5, 2)
  await awaitStoredSets(session, exerciseA, [{ weight: 135, reps: 5, count: 2 }])
  const alphaBefore = rawSetsJson(exerciseA)

  await typeFirstSet(session, exerciseB, 'Write Path Beta', 95, 10, 3)
  await awaitStoredSets(session, exerciseB, [{ weight: 95, reps: 10, count: 3 }])

  expect(rowsFor(exerciseB)).toHaveLength(1)
  expect(storedSets(exerciseB)).toEqual([{ weight: 95, reps: 10, count: 3 }])

  expect(rawSetsJson(exerciseA)).toBe(alphaBefore)
  expect(rowsFor(exerciseA)).toHaveLength(1)
})

const TWIN_LINES: Record<'count' | 'weight' | 'reps', string>[] = [
  { count: '2', weight: '135', reps: '5' },
  { count: '3', weight: '135', reps: '5' },
]

test('two lines typed at the same weight and reps are stored as one line whose count is the sum of both', async ({
  page,
}) => {
  const exerciseA = seedExerciseScheduledToday('Write Path Alpha')

  const session = await signInAsBruno(page)

  await expect(cardFor(page, exerciseA)).toBeVisible()
  await awaitMountPrefill(session)
  await awaitQuietCard(session, exerciseA, 'Write Path Alpha')

  await addSetButtonOf(page, exerciseA).click()
  await expect(rowIdsOf(page, exerciseA)).toHaveCount(2)

  // Read while both rows are still blank and therefore unmoved: this is the order
  // the lifter sees and counts, and the ids are how every field below is reached.
  const draftIds = await rowDraftIdsInOrderOf(page, exerciseA)
  expect(draftIds, 'the card holds two lines').toHaveLength(2)

  for (const [index, values] of TWIN_LINES.entries()) {
    for (const field of ['count', 'weight', 'reps'] as const) {
      await fieldOfRow(page, exerciseA, field, draftIds[index]).fill(values[field])
    }
  }

  // The two pins are deliberately different, and the difference is the claim: the
  // wire carried the two lines exactly as typed, and the column holds one line
  // whose count is neither of them. A write path that dropped the count, summed it
  // wrongly, or never folded at all fails one side or the other.
  await awaitStoredSets(
    session,
    exerciseA,
    [{ weight: 135, reps: 5, count: 5 }],
    [
      { weight: 135, reps: 5, count: 2 },
      { weight: 135, reps: 5, count: 3 },
    ],
  )

  expect(rowsFor(exerciseA)).toHaveLength(1)
  expect(storedSets(exerciseA)).toEqual([{ weight: 135, reps: 5, count: 5 }])
})

test('no second write path fired — the row inventory is exactly the exercises written', async ({
  page,
}) => {
  // Three keystroke→save cycles in sequence is three full 5000 ms debounce windows
  // of expect.poll waiting, before the navigations, mount pre-fills and fills are
  // counted. The suite default is one window's floor.
  test.setTimeout(60_000)

  const exerciseA = seedExerciseScheduledToday('Write Path Alpha')
  const exerciseB = seedExerciseScheduledToday('Write Path Beta')

  const session = await signInAsBruno(page)

  await expect(cardFor(page, exerciseA)).toBeVisible()
  await typeFirstSet(session, exerciseA, 'Write Path Alpha', 135, 5, 2)
  await awaitStoredSets(session, exerciseA, [{ weight: 135, reps: 5, count: 2 }])

  // The re-save belongs in this case: a resurrected second write path only
  // duplicates on the SECOND write, so an inventory taken after one write per
  // exercise would stay green while the upsert was appending rows.
  await changeWeight(session, exerciseA, 'Write Path Alpha', 185)
  await awaitStoredSets(session, exerciseA, [{ weight: 185, reps: 5, count: 2 }])

  await typeFirstSet(session, exerciseB, 'Write Path Beta', 95, 10, 3)
  await awaitStoredSets(session, exerciseB, [{ weight: 95, reps: 10, count: 3 }])

  const inventory = db
    .prepare(
      'SELECT user_id, exercise_id, date, COUNT(*) AS rows FROM workout_logs WHERE user_id = 1 GROUP BY user_id, exercise_id, date ORDER BY exercise_id',
    )
    .all() as { user_id: number; exercise_id: number; date: string; rows: number }[]

  const total = db.prepare('SELECT COUNT(*) AS total FROM workout_logs WHERE user_id = 1').get() as {
    total: number
  }

  expect(total.total, 'a third row is the fingerprint of a resurrected write path').toBe(2)
  expect(inventory).toEqual([
    { user_id: 1, exercise_id: exerciseA, date: storedDate(), rows: 1 },
    { user_id: 1, exercise_id: exerciseB, date: storedDate(), rows: 1 },
  ])
})

test('the page still renders after the deletion — both cards, no error, no dev overlay', async ({
  page,
}) => {
  const exerciseA = seedExerciseScheduledToday('Write Path Alpha')
  const exerciseB = seedExerciseScheduledToday('Write Path Beta')

  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))

  await signInAsBruno(page)

  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toBeVisible()
  await expect(cardFor(page, exerciseA)).toBeVisible()
  await expect(cardFor(page, exerciseB)).toBeVisible()
  await expect(cardFor(page, exerciseA).getByRole('heading', { name: 'Write Path Alpha' })).toBeVisible()
  await expect(cardFor(page, exerciseB).getByRole('heading', { name: 'Write Path Beta' })).toBeVisible()

  await expect(errorOf(page, exerciseA)).toHaveCount(0)
  await expect(errorOf(page, exerciseB)).toHaveCount(0)

  // A reference to the deleted module that survived into the client bundle shows
  // up here rather than as a card.
  await expect(page.locator('nextjs-portal')).toBeHidden()
  expect(pageErrors).toEqual([])
})

test('a rejected save surfaces on the card and writes no row', async ({ page }) => {
  const exerciseC = seedExerciseScheduledToday('Write Path Rejected')

  const session = await signInAsBruno(page)

  await expect(cardFor(page, exerciseC)).toBeVisible()
  await typeFirstSet(session, exerciseC, 'Write Path Rejected', -10, 5, 2)

  await expect(errorOf(page, exerciseC)).toBeVisible()
  await expect(errorOf(page, exerciseC)).not.toHaveText('')

  expect(rowsFor(exerciseC)).toHaveLength(0)
  expect(storedSets(exerciseC)).toBeNull()
})

// ── whose id the save carries ─────────────────────────────────────────────────
//
// Every case above signs in as Bruno, whose id is 1, so four numbers that ought
// to be causally linked are numerically identical: the value in the
// kachalka.userId cookie, the id resolveCommander hands CommanderProvider
// (src/app/layout.tsx:24-43), the id useCommanderId hands the page
// (src/app/today/page.tsx:215), and the user_id the row lands under. A page that
// passed a literal 1 to logWorkoutAction instead of the id it read out of the
// context would keep all seven green, and so would one that never left the
// provider. The unit spec cannot close this either — it mocks the action module
// outright, so the id stops at the feature's edge.
//
// Only a commander who is not 1 separates the two pages, and only the browser
// reaches the layout half of the chain: cookie -> resolveCommander ->
// CommanderProvider -> useCommanderId -> logWorkoutAction -> workout_logs.user_id.

function seedCommander(name: string): number {
  return Number(
    db
      .prepare(
        "INSERT INTO users (name, created_at, is_active) VALUES (?, CAST(strftime('%s','now') AS INTEGER), 1)",
      )
      .run(name).lastInsertRowid,
  )
}

function seedExerciseScheduledFor(userId: number, name: string): number {
  const exerciseId = Number(
    db.prepare('INSERT INTO exercises (name, user_id) VALUES (?, ?)').run(name, userId)
      .lastInsertRowid,
  )
  db.prepare('INSERT INTO user_routines (user_id, exercise_id, day_of_week) VALUES (?, ?, ?)').run(
    userId,
    exerciseId,
    routineDay(),
  )
  return exerciseId
}

function rowsOwnedBy(userId: number): { id: number; sets: unknown }[] {
  return db.prepare('SELECT id, sets FROM workout_logs WHERE user_id = ?').all(userId) as {
    id: number
    sets: unknown
  }[]
}

test('the save is written for the commander holding the saved choice, not for the seeded one', async ({
  page,
}) => {
  // A cold compile of /today, the mount effect's three awaited actions, one full
  // 5000 ms debounce window and two database polls. The suite default is one
  // window's floor with nothing else counted.
  test.setTimeout(60_000)

  const commander = seedCommander('Write Path Stranger')
  const strangerExercise = seedExerciseScheduledFor(commander, 'Stranger Squad Press')
  // Bruno keeps a card scheduled on the same day so the id on the wire cannot be
  // "the first user in the table" or "the only exercise the page could see": two
  // commanders are scheduled different exercises and each must reach only its own.
  const brunoExercise = seedExerciseScheduledToday('Write Path Alpha')

  expect(
    commander,
    'a second commander that lands on id 1 proves nothing this file does not already prove',
  ).not.toBe(BRUNO_USER_ID)

  const session = await signInAs(page, commander)

  // Not bounced, and looking at their own day: the layout resolved the saved
  // choice, seeded the real CommanderProvider with it, and the page read that id
  // back out to ask for the day's exercises.
  await expect(page).toHaveURL(/\/today$/)
  await expect(page.getByRole('heading', { name: "TODAY'S BATTLE" })).toBeVisible()
  await expect(cardFor(page, strangerExercise)).toBeVisible()
  await expect(cardFor(page, brunoExercise)).toHaveCount(0)

  await typeFirstSet(session, strangerExercise, 'Stranger Squad Press', 135, 5, 2)

  await expect
    .poll(() => session.saves.length, {
      message: 'no logWorkoutAction carrying this commander ever left the page',
    })
    .toBe(1)

  // The burst is one write, and it is the stranger's: nothing under the seeded
  // commander's name left the page, which is what a page reading a constant
  // rather than the context would have produced.
  const underBruno = session.calls.filter(
    (call) => call.args.length === 4 && call.args[0] === BRUNO_USER_ID,
  )
  expect(underBruno, 'a save under the other commander means the page ignored the context').toEqual(
    []
  )

  const [sent] = session.saves
  expect(sent.exerciseId).toBe(strangerExercise)
  expect(sent.date, 'the save went to the date the page stores under').toBe(storedDate())
  expect(sent.sets).toEqual([{ weight: 135, reps: 5, count: 2 }])

  await expect
    .poll(() => rowsOwnedBy(commander).length, {
      message: `the stranger's save never reached workout_logs on ${storedDate()}`,
    })
    .toBe(1)

  const [row] = rowsOwnedBy(commander)
  expect(parseSets(row.sets)).toEqual([{ weight: 135, reps: 5, count: 2 }])
  expect(
    rowsOwnedBy(BRUNO_USER_ID),
    'the seeded commander holds a row nobody typed for them',
  ).toHaveLength(0)
})
