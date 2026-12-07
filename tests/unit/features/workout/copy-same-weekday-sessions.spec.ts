import { describe, it, expect, vi, beforeEach } from 'vitest'
import { copySameWeekdaySessionsUseCase } from '@/features/workout/copy-same-weekday-sessions'
import type { WorkoutRepository } from '@/features/workout/workout-repository'
import type { RoutineRepository } from '@/features/routine/routine-repository'
import type { ExerciseRepository } from '@/features/exercise/exercise-repository'
import type { DayOfWeek } from '@/features/routine/routine-entity'
import type { WorkoutLog, WorkoutSet } from '@/features/workout/types'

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
}

// One wiring of the three repositories plus the injected id mint, reading like
// the store it stands in for: `findByDateAndExercise` answers from what `create`
// has already put there, so a second pass over the same exercise really does see
// the row the first pass wrote.
function run(harness: Harness = {}) {
  const routineRepo = makeRoutineRepo()
  const workoutRepo = makeWorkoutRepo()
  const exerciseRepo = makeExerciseRepo()
  const createSetId = makeSetId()
  const now = harness.now ?? SATURDAY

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
  )

  return {
    result: useCase.execute(USER, now),
    routineRepo,
    workoutRepo,
    exerciseRepo,
    createSetId,
    created,
  }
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

      expect(result.copied).toEqual([{ exerciseId: 10, exerciseName: 'Squat', setCount: 1 }])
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
      expect(result.copied[0].setCount).toBe(1)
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
      expect(result.copied[0].setCount).toBe(2)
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

      expect(result.copied).toEqual([{ exerciseId: 10, exerciseName: 'Squat', setCount: 1 }])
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
      expect(result.copied).toEqual([{ exerciseId: 11, exerciseName: 'Squat', setCount: 1 }])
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

      expect(result.copied).toEqual([{ exerciseId: 10, exerciseName: 'Squat', setCount: 1 }])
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

      expect(result.copied).toEqual([{ exerciseId: 10, exerciseName: 'UNKNOWN', setCount: 1 }])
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
