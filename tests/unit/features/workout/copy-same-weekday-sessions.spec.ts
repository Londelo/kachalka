import { describe, it, expect, vi, beforeEach } from 'vitest'
import { copySameWeekdaySessionsUseCase } from '@/features/workout/copy-same-weekday-sessions'
import type { WorkoutRepository } from '@/features/workout/workout-repository'
import type { RoutineRepository } from '@/features/routine/routine-repository'
import type { ExerciseRepository } from '@/features/exercise/exercise-repository'
import type { DayOfWeek } from '@/features/routine/routine-entity'
import type { WorkoutLog, WorkoutSet } from '@/features/workout/types'
import type { ClearedDayRepository } from '@/features/workout/cleared-day-repository'
import type { ClearedDay } from '@/features/workout/cleared-day'

// The whole contract of this use case hangs on one Date: `today` and `weekday`
// must both come from it, so a copied session can never be last Thursday laid
// onto a Friday. Every scenario below therefore passes a fixed Date rather than
// a mocked clock — the caller owns the clock here, and mocking it would hide the
// one bug this file exists to catch.
const USER = 1
const SATURDAY = new Date(2026, 11, 5, 10, 0, 0)
const SATURDAY_ISO = '2026-12-05'
const SATURDAY_INDEX = 5

type StoredLine = { id: string; weight: number; reps: number; count?: number }

function makeWorkoutRepo(overrides?: Partial<WorkoutRepository>) {
  return {
    findById: vi.fn(),
    create: vi.fn(),
    findByDateAndExercise: vi.fn(),
    findByDate: vi.fn(),
    findAllByUser: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    findByDayOfWeek: vi.fn(),
    findLatestForExercise: vi.fn(),
    findMostRecentSameWeekdayBefore: vi.fn(),
    findHistoryByDate: vi.fn(),
    ...overrides,
  } as unknown as any
}

function makeRoutineRepo(overrides?: Partial<RoutineRepository>) {
  return {
    findById: vi.fn(),
    findByUserAndDay: vi.fn(),
    findByUserExerciseAndDay: vi.fn(),
    findAllByUser: vi.fn(),
    findAllByUserGroupedByDay: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
    exists: vi.fn(),
    exerciseExists: vi.fn(),
    ...overrides,
  } as unknown as any
}

function makeExerciseRepo(overrides?: Partial<ExerciseRepository>) {
  return {
    findById: vi.fn(),
    findByName: vi.fn(),
    findAll: vi.fn(),
    create: vi.fn(),
    updateName: vi.fn(),
    delete: vi.fn(),
    findByOwner: vi.fn(),
    inAnyRoutine: vi.fn(),
    ...overrides,
  } as unknown as any
}

// The marker repository is the only lever the cleared-day guard has: the copy
// builds its own check over the repository it was handed, so a row answers
// 'cleared', nothing answers 'not-cleared', and a throw answers 'lookup-failed'.
// The three verdicts' construction is is-today-cleared.spec.ts's subject, not
// this file's — here they are inputs.
type MarkerAnswer =
  | { kind: 'absent' }
  | { kind: 'row' }
  | { kind: 'throw'; error: Error }

const CLEARED_ROW: ClearedDay = {
  id: 77,
  userId: USER,
  date: SATURDAY_ISO,
  createdAt: '2026-12-05T08:00:00.000Z',
}

type ClearedDayRepoMock = ClearedDayRepository & {
  find: ReturnType<typeof vi.fn>
  mark: ReturnType<typeof vi.fn>
  unmark: ReturnType<typeof vi.fn>
}

function makeClearedDayRepo(marker: MarkerAnswer): ClearedDayRepoMock {
  const repo = {
    find: vi.fn(),
    mark: vi.fn(),
    unmark: vi.fn(),
  }

  if (marker.kind === 'row') {
    repo.find.mockReturnValue(CLEARED_ROW)
  } else if (marker.kind === 'throw') {
    repo.find.mockImplementation(() => {
      throw marker.error
    })
  } else {
    repo.find.mockReturnValue(undefined)
  }

  return repo as ClearedDayRepoMock
}

// Ids arrive in call order so id assignment is assertable, and so a second call
// for one output line is visible rather than silently returning the same string.
function makeSetId() {
  let issued = 0
  return vi.fn(() => `id-${++issued}`)
}

function makeAssignment(exerciseId: number, dayOfWeek: DayOfWeek) {
  return { id: { value: exerciseId }, userId: USER, exerciseId, dayOfWeek }
}

function makeStoredLog(sets: unknown, exerciseId: number, date: string): WorkoutLog {
  return {
    id: 500 + exerciseId,
    userId: USER,
    exerciseId,
    date,
    sets: sets as WorkoutSet[],
    createdAt: '2026-11-28T00:00:00.000Z',
    updatedAt: '2026-11-28T00:00:00.000Z',
  }
}

type Harness = {
  assignments?: ReturnType<typeof makeAssignment>[]
  sources?: Record<number, unknown>
  alreadyLogged?: number[]
  exerciseNames?: Record<number, string | undefined>
  now?: Date
  userId?: number
  marker?: MarkerAnswer
}

// One wiring of the three repositories plus the injected id mint, reading like
// the store it stands in for: `findByDateAndExercise` answers from what `create`
// has already put there, so a second pass over the same exercise really does see
// the row the first pass wrote.
function wire(harness: Harness = {}) {
  const routineRepo = makeRoutineRepo()
  const workoutRepo = makeWorkoutRepo()
  const exerciseRepo = makeExerciseRepo()
  const createSetId = makeSetId()
  const now = harness.now ?? SATURDAY
  const userId = harness.userId ?? USER
  const clearedDayRepo = harness.marker ? makeClearedDayRepo(harness.marker) : undefined

  const created: Omit<WorkoutLog, 'id' | 'createdAt' | 'updatedAt'>[] = []

  routineRepo.findAllByUser.mockReturnValue(harness.assignments ?? [])

  workoutRepo.findByDateAndExercise.mockImplementation(
    (_userId: number, date: string, exerciseId: number) => {
      if (harness.alreadyLogged?.includes(exerciseId)) {
        return makeStoredLog([{ id: 'today', weight: 1, reps: 1, count: 1 }], exerciseId, date)
      }
      const mine = created.find((log) => log.date === date && log.exerciseId === exerciseId)
      return mine && makeStoredLog(mine.sets, exerciseId, date)
    },
  )

  // A key present in `sources` is a log found, whatever its `sets` holds; a key
  // absent is the repository answering "nothing on that weekday, ever".
  workoutRepo.findMostRecentSameWeekdayBefore.mockImplementation(
    (_userId: number, exerciseId: number) => {
      const sources = harness.sources
      if (!sources || !Object.prototype.hasOwnProperty.call(sources, exerciseId)) return undefined
      return makeStoredLog(sources[exerciseId], exerciseId, '2026-11-28')
    },
  )

  workoutRepo.create.mockImplementation(
    (log: Omit<WorkoutLog, 'id' | 'createdAt' | 'updatedAt'>) => {
      created.push(log)
      return { ...log, id: created.length, createdAt: '', updatedAt: '' }
    },
  )

  exerciseRepo.findById.mockImplementation((exerciseId: number) => {
    const names = harness.exerciseNames ?? {}
    if (Object.prototype.hasOwnProperty.call(names, exerciseId)) {
      const name = names[exerciseId]
      return name === undefined ? undefined : { id: { value: exerciseId }, name }
    }
    return { id: { value: exerciseId }, name: 'Squat' }
  })

  const useCase = copySameWeekdaySessionsUseCase(
    routineRepo,
    workoutRepo,
    exerciseRepo,
    createSetId,
    clearedDayRepo,
  )

  return {
    execute: () => useCase.execute(userId, now),
    routineRepo,
    workoutRepo,
    exerciseRepo,
    clearedDayRepo,
    createSetId,
    created,
  }
}

// The ordinary arrival: wire the store, walk in, take the result. A case that
// has to catch a throw from inside the arrival reaches for `wire` instead, so
// the repositories are still in hand afterwards.
function run(harness: Harness = {}) {
  const wiring = wire(harness)

  return { ...wiring, result: wiring.execute() }
}

// A guard case always names its verdict, so there the marker repository is never
// the optional collaborator — it is the thing under test, and must be in hand.
type GuardedHarness = Omit<Harness, 'marker'> & { marker: MarkerAnswer }

function wireGuarded(harness: GuardedHarness) {
  return wire(harness) as ReturnType<typeof wire> & { clearedDayRepo: ClearedDayRepoMock }
}

function guarded(harness: GuardedHarness) {
  const wiring = wireGuarded(harness)

  return { ...wiring, result: wiring.execute() }
}

// The one-assignment Saturday case, the shape almost every scenario needs: one
// Squat on Saturday, a source log available unless `sets` says otherwise.
function oneExerciseOnSaturday(sets: unknown) {
  return run({
    assignments: [makeAssignment(10, 'Saturday')],
    sources: { 10: sets },
  })
}

// The same single exercise, scheduled on a named weekday and run against a named
// instant — the shape the clock cases need, where the weekday and the date are
// the two things being pinned.
function oneExerciseOn(sets: unknown, dayOfWeek: DayOfWeek, now: Date) {
  return run({
    assignments: [makeAssignment(10, dayOfWeek)],
    sources: { 10: sets },
    now,
  })
}

const ONE_LEGAL_LINE: StoredLine[] = [{ id: 's1', weight: 100, reps: 5, count: 3 }]

beforeEach(() => {
  vi.clearAllMocks()
})

describe('copySameWeekdaySessionsUseCase', () => {
  describe('the decision table', () => {
    it('copies one source line into one new session dated today', () => {
      const { result, workoutRepo } = oneExerciseOnSaturday(ONE_LEGAL_LINE)

      expect(result.copied).toEqual([{ exerciseId: 10, exerciseName: 'Squat', setCount: 3 }])
      expect(result.skippedAlreadyLogged).toEqual([])
      expect(result.skippedNoSource).toEqual([])
      expect(workoutRepo.create).toHaveBeenCalledTimes(1)
      expect(workoutRepo.create).toHaveBeenCalledWith({
        userId: USER,
        exerciseId: 10,
        date: SATURDAY_ISO,
        sets: [{ id: 'id-1', weight: 100, reps: 5, count: 3 }],
      })
    })

    it('folds two lines of equal weight and reps into one with the counts summed', () => {
      const { result, workoutRepo, createSetId } = oneExerciseOnSaturday([
        { id: 's1', weight: 100, reps: 5, count: 3 },
        { id: 's2', weight: 100, reps: 5, count: 2 },
      ])

      expect(workoutRepo.create.mock.calls[0][0].sets).toEqual([
        { id: 'id-1', weight: 100, reps: 5, count: 5 },
      ])
      expect(result.copied[0].setCount).toBe(5)
      expect(createSetId).toHaveBeenCalledTimes(1)
    })

    it('keeps two distinct lines as two lines with two minted ids', () => {
      const { result, workoutRepo, createSetId } = oneExerciseOnSaturday([
        { id: 's1', weight: 100, reps: 5, count: 3 },
        { id: 's2', weight: 60, reps: 8, count: 1 },
      ])

      expect(workoutRepo.create.mock.calls[0][0].sets).toEqual([
        { id: 'id-1', weight: 100, reps: 5, count: 3 },
        { id: 'id-2', weight: 60, reps: 8, count: 1 },
      ])
      expect(result.copied[0].setCount).toBe(4)
      expect(createSetId).toHaveBeenCalledTimes(2)
    })

    it('materialises an explicit count of 1 on a source line that carried none', () => {
      const { workoutRepo } = oneExerciseOnSaturday([{ id: 's1', weight: 70, reps: 10 }])

      expect(workoutRepo.create.mock.calls[0][0].sets).toStrictEqual([
        { id: 'id-1', weight: 70, reps: 10, count: 1 },
      ])
    })

    it('short-circuits an exercise already logged today, before any same-weekday lookup', () => {
      const { result, workoutRepo } = run({
        assignments: [makeAssignment(10, 'Saturday')],
        sources: { 10: ONE_LEGAL_LINE },
        alreadyLogged: [10],
      })

      expect(result.skippedAlreadyLogged).toEqual([10])
      expect(result.copied).toEqual([])
      expect(result.skippedNoSource).toEqual([])
      expect(workoutRepo.create).not.toHaveBeenCalled()
      expect(workoutRepo.findMostRecentSameWeekdayBefore).not.toHaveBeenCalled()
    })

    it('skips an exercise with no same-weekday source', () => {
      const { result, workoutRepo } = run({ assignments: [makeAssignment(10, 'Saturday')] })

      expect(result.skippedNoSource).toEqual([10])
      expect(result.copied).toEqual([])
      expect(workoutRepo.create).not.toHaveBeenCalled()
    })

    it.each([
      { name: 'a zero weight', line: { id: 's1', weight: 0, reps: 5, count: 1 } },
      { name: 'a negative weight', line: { id: 's1', weight: -1, reps: 5, count: 1 } },
      { name: 'a NaN weight', line: { id: 's1', weight: NaN, reps: 5, count: 1 } },
      { name: 'a non-numeric weight', line: { id: 's1', weight: 'heavy', reps: 5, count: 1 } },
      { name: 'a zero rep count', line: { id: 's1', weight: 100, reps: 0, count: 1 } },
      { name: 'a negative rep count', line: { id: 's1', weight: 100, reps: -1, count: 1 } },
      { name: 'a NaN rep count', line: { id: 's1', weight: 100, reps: NaN, count: 1 } },
      { name: 'a zero count', line: { id: 's1', weight: 100, reps: 5, count: 0 } },
      { name: 'a negative count', line: { id: 's1', weight: 100, reps: 5, count: -1 } },
      { name: 'a count that floors below one', line: { id: 's1', weight: 100, reps: 5, count: 0.5 } },
    ])(
      'lands a source whose only line is $name in skippedNoSource without walking further back',
      ({ line }) => {
        const { result, workoutRepo } = oneExerciseOnSaturday([line])

        expect(result.skippedNoSource).toEqual([10])
        expect(result.copied).toEqual([])
        expect(workoutRepo.create).not.toHaveBeenCalled()
        // Found-but-unusable is found: the walk stops at the most recent source,
        // it does not keep digging for an older week with better rows.
        expect(workoutRepo.findMostRecentSameWeekdayBefore).toHaveBeenCalledTimes(1)
      },
    )

    it('copies only the legal line from a source of mixed legality', () => {
      const { result, workoutRepo } = oneExerciseOnSaturday([
        { id: 's1', weight: 100, reps: 5, count: 1 },
        { id: 's2', weight: 0, reps: 5, count: 1 },
      ])

      expect(workoutRepo.create.mock.calls[0][0].sets).toEqual([
        { id: 'id-1', weight: 100, reps: 5, count: 1 },
      ])
      expect(result.copied[0].setCount).toBe(1)
    })

    it('copies a fractional-rep line, because validateSet sets no integer rule on reps', () => {
      const { result, workoutRepo } = oneExerciseOnSaturday([
        { id: 's1', weight: 100, reps: 1.5, count: 1 },
      ])

      expect(result.copied).toEqual([{ exerciseId: 10, exerciseName: 'Squat', setCount: 1 }])
      expect(workoutRepo.create.mock.calls[0][0].sets).toEqual([
        { id: 'id-1', weight: 100, reps: 1.5, count: 1 },
      ])
    })

    it('skips a source log with no lines at all', () => {
      const { result, workoutRepo } = oneExerciseOnSaturday([])

      expect(result.skippedNoSource).toEqual([10])
      expect(workoutRepo.create).not.toHaveBeenCalled()
    })

    it.each([
      { name: 'double-encoded JSON text', sets: '[{"id":"s1","weight":100,"reps":5,"count":1}]' },
      { name: 'null', sets: null },
      { name: 'undefined', sets: undefined },
      { name: 'a bare object', sets: { id: 's1', weight: 100, reps: 5 } },
    ])('skips a legacy source whose sets arrived as $name without throwing', ({ sets }) => {
      const runIt = () => oneExerciseOnSaturday(sets)

      expect(runIt).not.toThrow()
      expect(runIt().result.skippedNoSource).toEqual([10])
    })

    it('answers three empty arrays when nothing is scheduled on today’s weekday', () => {
      const { result, workoutRepo } = run({
        assignments: [makeAssignment(10, 'Monday'), makeAssignment(11, 'Wednesday')],
        sources: { 10: ONE_LEGAL_LINE, 11: ONE_LEGAL_LINE },
      })

      expect(result).toEqual({ copied: [], skippedAlreadyLogged: [], skippedNoSource: [] })
      expect(workoutRepo.create).not.toHaveBeenCalled()
      expect(workoutRepo.findMostRecentSameWeekdayBefore).not.toHaveBeenCalled()
    })

    it('never creates a session with an empty set list, on any path', () => {
      const { workoutRepo } = run({
        assignments: [
          makeAssignment(10, 'Saturday'),
          makeAssignment(11, 'Saturday'),
          makeAssignment(12, 'Saturday'),
          makeAssignment(13, 'Saturday'),
        ],
        sources: { 10: ONE_LEGAL_LINE, 11: [], 12: [{ id: 's1', weight: 0, reps: 5 }], 13: 'junk' },
      })

      expect(workoutRepo.create).toHaveBeenCalledTimes(1)
      for (const call of workoutRepo.create.mock.calls) {
        expect(call[0].sets.length).toBeGreaterThan(0)
      }
    })
  })

  describe('each exercise decides independently', () => {
    it('copies the exercise with a source and reports the one without it as skipped', () => {
      const { result, workoutRepo } = run({
        assignments: [makeAssignment(10, 'Saturday'), makeAssignment(11, 'Saturday')],
        sources: { 10: ONE_LEGAL_LINE },
      })

      expect(result.copied).toEqual([{ exerciseId: 10, exerciseName: 'Squat', setCount: 3 }])
      expect(result.skippedNoSource).toEqual([11])
      expect(result.skippedAlreadyLogged).toEqual([])
      expect(workoutRepo.create).toHaveBeenCalledTimes(1)
    })

    it('skips the exercise already logged today and still copies the other', () => {
      const { result, workoutRepo } = run({
        assignments: [makeAssignment(10, 'Saturday'), makeAssignment(11, 'Saturday')],
        sources: { 10: ONE_LEGAL_LINE, 11: ONE_LEGAL_LINE },
        alreadyLogged: [10],
      })

      expect(result.skippedAlreadyLogged).toEqual([10])
      expect(result.copied).toEqual([{ exerciseId: 11, exerciseName: 'Squat', setCount: 3 }])
      expect(workoutRepo.create).toHaveBeenCalledTimes(1)
      expect(workoutRepo.create.mock.calls[0][0].exerciseId).toBe(11)
    })

    it('lands each of three exercises in exactly one outcome array', () => {
      const { result } = run({
        assignments: [
          makeAssignment(10, 'Saturday'),
          makeAssignment(11, 'Saturday'),
          makeAssignment(12, 'Saturday'),
        ],
        sources: { 10: ONE_LEGAL_LINE, 12: [{ id: 's1', weight: 0, reps: 5 }] },
        alreadyLogged: [11],
      })

      expect(result.copied.map((entry) => entry.exerciseId)).toEqual([10])
      expect(result.skippedAlreadyLogged).toEqual([11])
      expect(result.skippedNoSource).toEqual([12])

      const allIds = [
        ...result.copied.map((entry) => entry.exerciseId),
        ...result.skippedAlreadyLogged,
        ...result.skippedNoSource,
      ]
      expect(allIds).toHaveLength(new Set(allIds).size)
    })

    it('sends the second pass over a doubly-assigned exercise to skippedAlreadyLogged', () => {
      const { result, workoutRepo } = run({
        assignments: [makeAssignment(10, 'Saturday'), makeAssignment(10, 'Saturday')],
        sources: { 10: ONE_LEGAL_LINE },
      })

      expect(result.copied).toEqual([{ exerciseId: 10, exerciseName: 'Squat', setCount: 3 }])
      expect(result.skippedAlreadyLogged).toEqual([10])
      expect(workoutRepo.create).toHaveBeenCalledTimes(1)
    })
  })

  describe('the one clock', () => {
    it('reads today’s date and today’s weekday from the same Date', () => {
      const { workoutRepo } = oneExerciseOnSaturday(ONE_LEGAL_LINE)

      expect(workoutRepo.findMostRecentSameWeekdayBefore).toHaveBeenCalledWith(
        USER,
        10,
        SATURDAY_ISO,
        SATURDAY_INDEX,
      )
      expect(workoutRepo.create.mock.calls[0][0].date).toBe(SATURDAY_ISO)
    })

    it('agrees with itself at local midnight on a Sunday', () => {
      const { workoutRepo } = oneExerciseOn(ONE_LEGAL_LINE, 'Sunday', new Date(2026, 11, 6, 0, 30, 0))

      expect(workoutRepo.findMostRecentSameWeekdayBefore).toHaveBeenCalledWith(USER, 10, '2026-12-06', 6)
      expect(workoutRepo.create.mock.calls[0][0].date).toBe('2026-12-06')
    })

    it('stays on the local day in the evening, where a UTC date would roll to tomorrow', () => {
      // 23:30 in the local zone is already the next day in UTC. A UTC-based date
      // helper paired with the local getDay() would ask for Saturday's source and
      // stamp the log Sunday — the exact fault this use case forbids.
      const { workoutRepo } = oneExerciseOn(ONE_LEGAL_LINE, 'Saturday', new Date(2026, 11, 5, 23, 30, 0))

      expect(workoutRepo.findMostRecentSameWeekdayBefore).toHaveBeenCalledWith(USER, 10, '2026-12-05', 5)
      expect(workoutRepo.create.mock.calls[0][0].date).toBe('2026-12-05')
    })

    it('selects Monday assignments and weekday 0 on a Monday', () => {
      const { result, workoutRepo } = run({
        assignments: [makeAssignment(10, 'Monday'), makeAssignment(11, 'Sunday')],
        sources: { 10: ONE_LEGAL_LINE, 11: ONE_LEGAL_LINE },
        now: new Date(2026, 11, 7, 9, 0, 0),
      })

      expect(result.copied.map((entry) => entry.exerciseId)).toEqual([10])
      expect(workoutRepo.findMostRecentSameWeekdayBefore).toHaveBeenCalledWith(USER, 10, '2026-12-07', 0)
    })

    it('selects Sunday assignments and weekday 6 on a Sunday', () => {
      const { result, workoutRepo } = run({
        assignments: [makeAssignment(10, 'Monday'), makeAssignment(11, 'Sunday')],
        sources: { 10: ONE_LEGAL_LINE, 11: ONE_LEGAL_LINE },
        now: new Date(2026, 11, 6, 9, 0, 0),
      })

      expect(result.copied.map((entry) => entry.exerciseId)).toEqual([11])
      expect(workoutRepo.findMostRecentSameWeekdayBefore).toHaveBeenCalledWith(USER, 11, '2026-12-06', 6)
    })

    it('never mutates the caller’s Date', () => {
      const now = new Date(2026, 11, 5, 10, 0, 0)
      const before = { time: now.getTime(), string: now.toString() }

      run({
        assignments: [makeAssignment(10, 'Saturday')],
        sources: { 10: ONE_LEGAL_LINE },
        now,
      })

      expect(now.getTime()).toBe(before.time)
      expect(now.toString()).toBe(before.string)
    })
  })

  describe('the minted ids', () => {
    it('mints one fresh id per output line across two sessions and never reuses a source id', () => {
      const { workoutRepo, createSetId } = run({
        assignments: [makeAssignment(10, 'Saturday'), makeAssignment(11, 'Saturday')],
        sources: {
          10: [
            { id: 's1', weight: 100, reps: 5, count: 1 },
            { id: 's2', weight: 60, reps: 8, count: 1 },
          ],
          11: [
            { id: 's3', weight: 200, reps: 3, count: 1 },
            { id: 's4', weight: 90, reps: 10, count: 1 },
          ],
        },
      })

      const minted = workoutRepo.create.mock.calls.flatMap((call: [Record<string, unknown>]) =>
        (call[0].sets as WorkoutSet[]).map((line) => line.id),
      )

      expect(minted).toEqual(['id-1', 'id-2', 'id-3', 'id-4'])
      expect(minted).toHaveLength(new Set(minted).size)
      expect(minted).not.toContain('s1')
      expect(minted).not.toContain('s2')
      expect(minted).not.toContain('s3')
      expect(minted).not.toContain('s4')
      expect(createSetId).toHaveBeenCalledTimes(4)
    })
  })

  describe('the exercise name', () => {
    it('reports the exercise’s own name', () => {
      const { result } = run({
        assignments: [makeAssignment(10, 'Saturday')],
        sources: { 10: ONE_LEGAL_LINE },
        exerciseNames: { 10: 'Bench Press' },
      })

      expect(result.copied[0].exerciseName).toBe('Bench Press')
    })

    it('reports UNKNOWN for a deleted exercise and copies it anyway', () => {
      const { result, workoutRepo } = run({
        assignments: [makeAssignment(10, 'Saturday')],
        sources: { 10: ONE_LEGAL_LINE },
        exerciseNames: { 10: undefined },
      })

      expect(result.copied).toEqual([{ exerciseId: 10, exerciseName: 'UNKNOWN', setCount: 3 }])
      expect(workoutRepo.create).toHaveBeenCalledTimes(1)
    })
  })

  describe('argument discipline', () => {
    it('hands the same-weekday lookup its four arguments positionally', () => {
      const { workoutRepo } = oneExerciseOnSaturday(ONE_LEGAL_LINE)

      const call = workoutRepo.findMostRecentSameWeekdayBefore.mock.calls[0]
      expect(call).toHaveLength(4)
      expect(call[0]).toBe(USER)
      expect(call[1]).toBe(10)
      expect(call[2]).toBe(SATURDAY_ISO)
      expect(call[3]).toBe(SATURDAY_INDEX)
    })

    it('never reaches for update, findLatestForExercise or findByDayOfWeek', () => {
      const { workoutRepo } = run({
        assignments: [
          makeAssignment(10, 'Saturday'),
          makeAssignment(11, 'Saturday'),
          makeAssignment(12, 'Saturday'),
        ],
        sources: { 10: ONE_LEGAL_LINE, 12: [{ id: 's1', weight: 0, reps: 5 }] },
      })

      expect(workoutRepo.update).not.toHaveBeenCalled()
      expect(workoutRepo.findLatestForExercise).not.toHaveBeenCalled()
      expect(workoutRepo.findByDayOfWeek).not.toHaveBeenCalled()
    })

    it.each([
      { name: 'nothing scheduled', harness: { assignments: [] } as Harness },
      {
        name: 'every exercise skipped',
        harness: {
          assignments: [makeAssignment(10, 'Saturday')],
          sources: {},
        } as Harness,
      },
      {
        name: 'an exercise copied',
        harness: {
          assignments: [makeAssignment(10, 'Saturday')],
          sources: { 10: ONE_LEGAL_LINE },
        } as Harness,
      },
    ])('answers all three arrays on the $name path, never a bare value', ({ harness }) => {
      const { result } = run(harness)

      expect(result).toBeDefined()
      expect(result).not.toBeNull()
      expect(Object.keys(result).sort()).toEqual([
        'copied',
        'skippedAlreadyLogged',
        'skippedNoSource',
      ])
      expect(Array.isArray(result.copied)).toBe(true)
      expect(Array.isArray(result.skippedAlreadyLogged)).toBe(true)
      expect(Array.isArray(result.skippedNoSource)).toBe(true)
    })
  })
})

// The guard is one decision made once, before any query: which verdict lets the
// copy run, which stop it, how many times the marker is read, and under what key.
// Nothing below re-asserts the copy's own source search, week-by-week walk-back,
// already-logged rule or per-exercise filtering — those are the subject of every
// describe block above. The marker repository is the sole lever, because the copy
// builds its check over the repository it was handed: a row is 'cleared', nothing
// is 'not-cleared', a throw is 'lookup-failed'.
describe('copySameWeekdaySessionsUseCase — the cleared-day guard', () => {
  const TWO_ON_SATURDAY = [makeAssignment(10, 'Saturday'), makeAssignment(11, 'Saturday')]
  const BOTH_HAVE_A_SOURCE = { 10: ONE_LEGAL_LINE, 11: ONE_LEGAL_LINE }
  const BUSY = () => new Error('SQLITE_BUSY')

  describe('what the verdict decides', () => {
    it('copies both sessions when the day is not cleared', () => {
      const { result, workoutRepo } = guarded({
        assignments: TWO_ON_SATURDAY,
        sources: BOTH_HAVE_A_SOURCE,
        marker: { kind: 'absent' },
      })

      expect(result.copied.map((entry) => entry.exerciseId)).toEqual([10, 11])
      expect(workoutRepo.findMostRecentSameWeekdayBefore).toHaveBeenCalledTimes(2)
      expect(workoutRepo.create).toHaveBeenCalledTimes(2)
    })

    it('creates nothing and reaches no query at all when the day is cleared', () => {
      const { result, routineRepo, workoutRepo } = guarded({
        assignments: TWO_ON_SATURDAY,
        sources: BOTH_HAVE_A_SOURCE,
        marker: { kind: 'row' },
      })

      expect(result.copied).toEqual([])
      expect(routineRepo.findAllByUser).not.toHaveBeenCalled()
      expect(workoutRepo.findByDateAndExercise).not.toHaveBeenCalled()
      expect(workoutRepo.findMostRecentSameWeekdayBefore).not.toHaveBeenCalled()
      expect(workoutRepo.create).not.toHaveBeenCalled()
    })

    it('creates nothing and reaches no query at all when the marker read fails', () => {
      const wiring = wireGuarded({
        assignments: TWO_ON_SATURDAY,
        sources: BOTH_HAVE_A_SOURCE,
        marker: { kind: 'throw', error: BUSY() },
      })

      // Fail closed, and fail quietly: a store that will not answer is not a
      // crash the commander has to see, and it is never a licence to re-fill.
      expect(() => wiring.execute()).not.toThrow()
      expect(wiring.routineRepo.findAllByUser).not.toHaveBeenCalled()
      expect(wiring.workoutRepo.findByDateAndExercise).not.toHaveBeenCalled()
      expect(wiring.workoutRepo.findMostRecentSameWeekdayBefore).not.toHaveBeenCalled()
      expect(wiring.workoutRepo.create).not.toHaveBeenCalled()
    })

    it('answers a cleared day with the copy’s own nothing-to-copy value, not an error', () => {
      const cleared = guarded({
        assignments: TWO_ON_SATURDAY,
        sources: BOTH_HAVE_A_SOURCE,
        marker: { kind: 'row' },
      }).result
      const nothingToCopy = guarded({ assignments: [], marker: { kind: 'absent' } }).result

      expect(cleared).toEqual(nothingToCopy)
      expect(cleared).toEqual({ copied: [], skippedAlreadyLogged: [], skippedNoSource: [] })
      expect(cleared).not.toBeInstanceOf(Error)
      expect(Object.keys(cleared).sort()).toEqual([
        'copied',
        'skippedAlreadyLogged',
        'skippedNoSource',
      ])
    })
  })

  describe('one read per arrival', () => {
    it.each([0, 1, 2, 3])(
      'reads the marker exactly once when %i exercises are scheduled',
      (count) => {
        const assignments = Array.from({ length: count }, (_, offset) =>
          makeAssignment(10 + offset, 'Saturday'),
        )
        const sources = Object.fromEntries(
          assignments.map((assignment) => [assignment.exerciseId, ONE_LEGAL_LINE]),
        )

        const { clearedDayRepo, routineRepo } = guarded({
          assignments,
          sources,
          marker: { kind: 'absent' },
        })

        expect(clearedDayRepo.find).toHaveBeenCalledTimes(1)
        expect(routineRepo.findAllByUser).toHaveBeenCalledTimes(1)
      },
    )
  })

  describe('the key the marker is read under', () => {
    it('reads the marker under the exact string it stamps its own rows with', () => {
      const { clearedDayRepo, created } = guarded({
        assignments: [makeAssignment(10, 'Saturday')],
        sources: { 10: ONE_LEGAL_LINE },
        marker: { kind: 'absent' },
      })

      expect(created).toHaveLength(1)
      expect(clearedDayRepo.find.mock.calls[0]).toHaveLength(2)
      expect(clearedDayRepo.find.mock.calls[0][1]).toBe(created[0].date)
    })

    it('reads the marker under the local day at 23:30, where the UTC day has already rolled over', () => {
      // Pinned rather than inherited from the host, so this case cannot go
      // vacuous on a UTC machine: local 23:30 here is already tomorrow in UTC.
      const previousTz = process.env.TZ
      process.env.TZ = 'Etc/GMT+5'

      try {
        const lateEvening = new Date(2026, 11, 5, 23, 30, 0)
        expect(lateEvening.toISOString().slice(0, 10)).toBe('2026-12-06')

        const { clearedDayRepo, created } = guarded({
          assignments: [makeAssignment(10, 'Saturday')],
          sources: { 10: ONE_LEGAL_LINE },
          marker: { kind: 'absent' },
          now: lateEvening,
        })

        expect(clearedDayRepo.find.mock.calls[0][1]).toBe('2026-12-05')
        expect(created[0].date).toBe('2026-12-05')
      } finally {
        if (previousTz === undefined) delete process.env.TZ
        else process.env.TZ = previousTz
      }
    })

    it('reads the marker under the same commander it looks the schedule up for', () => {
      const { clearedDayRepo, routineRepo, created } = guarded({
        assignments: [makeAssignment(10, 'Saturday')],
        sources: { 10: ONE_LEGAL_LINE },
        marker: { kind: 'absent' },
        userId: 9,
      })

      expect(clearedDayRepo.find.mock.calls[0][0]).toBe(9)
      expect(routineRepo.findAllByUser).toHaveBeenCalledWith(9)
      expect(created[0].userId).toBe(9)
    })
  })

  it('still leaves an exercise already logged today alone when the day is not cleared', () => {
    const { result, workoutRepo } = guarded({
      assignments: TWO_ON_SATURDAY,
      sources: BOTH_HAVE_A_SOURCE,
      alreadyLogged: [10],
      marker: { kind: 'absent' },
    })

    expect(result.skippedAlreadyLogged).toEqual([10])
    expect(result.copied.map((entry) => entry.exerciseId)).toEqual([11])
    expect(workoutRepo.create).toHaveBeenCalledTimes(1)
    expect(workoutRepo.create.mock.calls[0][0].exerciseId).toBe(11)
  })

  it('aborts before a single read or write when the marker check itself throws', () => {
    // The check swallows its own store failures, so the throw that can reach the
    // copy is a refused key — and the copy passes the guard no filter of its own.
    // An implementation that caught the check and carried on would copy here.
    const wiring = wireGuarded({
      assignments: TWO_ON_SATURDAY,
      sources: BOTH_HAVE_A_SOURCE,
      marker: { kind: 'row' },
      userId: 0,
    })

    expect(() => wiring.execute()).toThrow('userId must be a positive integer')
    expect(wiring.clearedDayRepo.find).not.toHaveBeenCalled()
    expect(wiring.routineRepo.findAllByUser).not.toHaveBeenCalled()
    expect(wiring.workoutRepo.findMostRecentSameWeekdayBefore).not.toHaveBeenCalled()
    expect(wiring.workoutRepo.create).not.toHaveBeenCalled()
    expect(wiring.created).toEqual([])
  })

  it.each([
    { verdict: 'not-cleared', marker: { kind: 'absent' } as MarkerAnswer },
    { verdict: 'cleared', marker: { kind: 'row' } as MarkerAnswer },
    { verdict: 'lookup-failed', marker: { kind: 'throw', error: BUSY() } as MarkerAnswer },
  ])('touches the marker table only to read it, on the $verdict path', ({ marker }) => {
    const { clearedDayRepo } = guarded({
      assignments: TWO_ON_SATURDAY,
      sources: BOTH_HAVE_A_SOURCE,
      marker,
    })

    expect(clearedDayRepo.find).toHaveBeenCalledTimes(1)
    expect(clearedDayRepo.mark).not.toHaveBeenCalled()
    expect(clearedDayRepo.unmark).not.toHaveBeenCalled()
  })
})
