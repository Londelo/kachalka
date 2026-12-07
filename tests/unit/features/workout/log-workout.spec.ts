import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { logWorkoutUseCase } from '@/features/workout/log-workout'
import type { WorkoutRepository } from '@/features/workout/workout-repository'
import type { ClearedDayRepository } from '@/features/workout/cleared-day-repository'
import type { WorkoutSet, WorkoutLog } from '@/features/workout/types'

// The one spelling, in this file, of each refusal this use case can hand back.
// Both blocks that pin these sentences read them from here, so neither can drift
// away from the other — the loose one surviving a change to the strict one is
// exactly what two copies of a sentence allow.
//
// Every fixture that reaches a per-line refusal is a one-line card, so the
// position log-workout.ts:16 hands validateSet (index + 1) is always 1. The
// `Line 1: ` prefix is part of the message the lifter is told — a card paints
// one error string for several lines — so it is part of what these cases pin.
// EMPTY_MSG is the empty-array guard’s own sentence, not a line’s: bare.
const WEIGHT_MSG = 'Line 1: Weight must be more than 0 — enter the weight you lifted, or remove the line.'
const REPS_MSG = 'Line 1: Reps must be at least 1 — enter how many reps you did, or remove the line.'
const COUNT_MSG = 'Line 1: Set count must be at least 1 — enter how many sets you did, or leave it blank for one.'
const EMPTY_MSG = 'Must log at least one set'

// The exact-message dialect: the message itself is the thing under test, so a
// case reads the thrown string and compares it whole. Never a substring match —
// that passes with or without the prefix the sentences above carry.
function thrownMessage(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    return (error as Error).message
  }
  throw new Error('Expected the use case to throw, but it returned normally.')
}

// The dates the marker cases are written against. LOGGED_DATE is the day being
// logged; PAST_DATE is a day that is definitely not today; CLOCK_TODAY is what
// the clock is pinned to so that a getTodayISO() slipping into the use case
// produces a string these cases can tell apart from the one they passed in.
const LOGGED_DATE = '2026-12-05'
const PAST_DATE = '2026-11-01'
const CLOCK_TODAY = '2026-12-07'
const WRITE_FAILURE_MESSAGE = 'Database connection lost'

function makeRepo(overrides?: Partial<WorkoutRepository>) {
  return {
    findById: vi.fn(),
    create: vi.fn(),
    findByDateAndExercise: vi.fn(),
    findByDate: vi.fn(),
    findAllByUser: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    findByDayOfWeek: vi.fn(),
    findHistoryByDate: vi.fn(),
    ...overrides,
  } as unknown as any
}

function makeClearedDayRepo(overrides?: Partial<ClearedDayRepository>) {
  return {
    find: vi.fn(),
    mark: vi.fn(),
    unmark: vi.fn(),
    ...overrides,
  } as unknown as any
}

function makeSavedLog(overrides?: Partial<WorkoutLog>) {
  return {
    id: 42,
    userId: 1,
    exerciseId: 5,
    date: LOGGED_DATE,
    sets: [{ id: 's1', reps: 5, weight: 100, count: 1 }],
    createdAt: '2026-12-05T00:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z',
    ...overrides,
  } as WorkoutLog
}

// Both repositories wired onto one shared call log, each entry the name of the
// method that ran, in the order it ran. `toHaveBeenCalled()` proves a call
// happened; only this log proves the marker was removed *after* the write.
// `throwOn` names the one method that fails, so a failed write and a failed
// unmark are the same fixture with one field changed.
function makeLoggedRepos(
  options: {
    existing?: WorkoutLog
    saved?: WorkoutLog
    throwOn?: { method: 'create' | 'update' | 'unmark'; error?: unknown }
  } = {},
) {
  const log: string[] = []
  const saved = options.saved ?? makeSavedLog()
  const failing = options.throwOn?.method
  const failure =
    options.throwOn && 'error' in options.throwOn
      ? options.throwOn.error
      : new Error(WRITE_FAILURE_MESSAGE)

  function step(label: string, value: unknown) {
    return () => {
      log.push(label)
      if (failing === label) {
        throw failure
      }
      return value
    }
  }

  const repo = makeRepo()
  repo.findByDateAndExercise.mockImplementation(step('findByDateAndExercise', options.existing))
  repo.create.mockImplementation(step('create', saved))
  repo.update.mockImplementation(step('update', saved))

  const clearedDayRepo = makeClearedDayRepo()
  clearedDayRepo.unmark.mockImplementation(step('unmark', undefined))

  return { log, repo, clearedDayRepo, saved }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('logWorkoutUseCase', () => {
  it('creates a new log when none exists', () => {
    const repo = makeRepo()
    repo.findByDateAndExercise.mockReturnValue(undefined)
    const savedLog = {
      id: 1,
      userId: 1,
      exerciseId: 5,
      date: '2025-01-01',
      sets: [{ id: 's1', reps: 5, weight: 100 }],
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    }
    repo.create.mockReturnValue(savedLog)

    const useCase = logWorkoutUseCase(repo)
    const result = useCase.execute(1, 5, '2025-01-01', [{ id: 's1', reps: 5, weight: 100 }])

    expect(result).toEqual(savedLog)
    expect(repo.findByDateAndExercise).toHaveBeenCalledWith(1, '2025-01-01', 5)
    expect(repo.create).toHaveBeenCalled()
    expect(repo.update).not.toHaveBeenCalled()
  })

  it('replaces sets when re-saving for the same exercise/date', () => {
    const repo = makeRepo()
    const existingLog = {
      id: 1,
      userId: 1,
      exerciseId: 5,
      date: '2025-01-01',
      sets: [{ id: 's1', reps: 5, weight: 100 }],
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    }
    repo.findByDateAndExercise.mockReturnValue(existingLog)
    const updatedLog = {
      ...existingLog,
      sets: [{ id: 's1', reps: 5, weight: 110 }],
    }
    repo.update.mockReturnValue(updatedLog)

    const useCase = logWorkoutUseCase(repo)
    const result = useCase.execute(1, 5, '2025-01-01', [{ id: 's1', reps: 5, weight: 110 }])

    expect(result).toEqual(updatedLog)
    // Sets should be replaced, not appended — old sets should NOT be present
    expect(repo.update).toHaveBeenCalledWith(1, [{ id: 's1', reps: 5, weight: 110, count: 1 }])
    expect(repo.create).not.toHaveBeenCalled()
  })

  it('throws when the row disappears before the update lands', () => {
    const repo = makeRepo()
    repo.findByDateAndExercise.mockReturnValue({
      id: 1,
      userId: 1,
      exerciseId: 5,
      date: '2025-01-01',
      sets: [{ id: 's1', reps: 5, weight: 100 }],
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    })
    repo.update.mockReturnValue(undefined)

    const useCase = logWorkoutUseCase(repo)

    expect(() =>
      useCase.execute(1, 5, '2025-01-01', [{ id: 's1', reps: 5, weight: 110 }]),
    ).toThrow('Workout log not found')
    expect(repo.create).not.toHaveBeenCalled()
  })

  it('throws when sets array is empty', () => {
    const repo = makeRepo()
    const useCase = logWorkoutUseCase(repo)

    expect(() => useCase.execute(1, 5, '2025-01-01', [])).toThrow(EMPTY_MSG)
    expect(repo.findByDateAndExercise).not.toHaveBeenCalled()
    expect(repo.create).not.toHaveBeenCalled()
  })

  it('throws when a set has invalid weight', () => {
    const repo = makeRepo()
    const useCase = logWorkoutUseCase(repo)

    expect(thrownMessage(() => useCase.execute(1, 5, '2025-01-01', [{ id: 's1', reps: 5, weight: -10 }]))).toBe(WEIGHT_MSG)
    expect(repo.create).not.toHaveBeenCalled()
  })

  it('returns the saved log', () => {
    const repo = makeRepo()
    repo.findByDateAndExercise.mockReturnValue(undefined)
    const savedLog = {
      id: 42,
      userId: 1,
      exerciseId: 5,
      date: '2025-01-01',
      sets: [{ id: 's1', reps: 5, weight: 100 }],
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    }
    repo.create.mockReturnValue(savedLog)

    const useCase = logWorkoutUseCase(repo)
    const result = useCase.execute(1, 5, '2025-01-01', [{ id: 's1', reps: 5, weight: 100 }])

    expect(result.id).toBe(42)
    expect(result).toBe(savedLog)
  })

  it('propagates repo.create errors', () => {
    const repo = makeRepo()
    repo.findByDateAndExercise.mockReturnValue(undefined)
    repo.create.mockImplementation(() => { throw new Error('Database connection lost') })

    const useCase = logWorkoutUseCase(repo)

    expect(() => useCase.execute(1, 5, '2025-01-01', [{ id: 's1', reps: 5, weight: 100 }])).toThrow('Database connection lost')
  })

  describe('refusal order — guard, then raw validation, then fold', () => {
    // The sentences these cases pin, and why they carry the `Line 1: ` prefix,
    // live with the constants at the top of the file. Every fixture below is a
    // one-line card, so the position is always 1.

    function untouchedRepo(repo: any) {
      expect(repo.findByDateAndExercise).not.toHaveBeenCalled()
      expect(repo.create).not.toHaveBeenCalled()
      expect(repo.update).not.toHaveBeenCalled()
    }

    it('stops at the empty guard before reaching the repository at all', () => {
      const repo = makeRepo()
      const useCase = logWorkoutUseCase(repo)

      expect(thrownMessage(() => useCase.execute(1, 5, '2025-01-01', []))).toBe(EMPTY_MSG)
      expect(repo.findByDateAndExercise).not.toHaveBeenCalled()
      expect(repo.create).not.toHaveBeenCalled()
      expect(repo.update).not.toHaveBeenCalled()
    })

    it('reports the count for an illegal count, never the empty-array message', () => {
      const repo = makeRepo()
      const useCase = logWorkoutUseCase(repo)

      const message = thrownMessage(() =>
        useCase.execute(1, 5, '2025-01-01', [{ id: 'a', reps: 5, weight: 100, count: -1 }]),
      )

      expect(message).toBe(COUNT_MSG)
      expect(message).not.toBe(EMPTY_MSG)
      untouchedRepo(repo)
    })

    it.each([
      { name: 'a zero count', line: { id: 'a', reps: 5, weight: 100, count: 0 }, message: COUNT_MSG },
      { name: 'a count that floors below one', line: { id: 'a', reps: 5, weight: 100, count: 0.5 }, message: COUNT_MSG },
      { name: 'negative reps', line: { id: 'a', reps: -1, weight: 100 }, message: REPS_MSG },
      { name: 'a zero weight', line: { id: 'a', reps: 5, weight: 0 }, message: WEIGHT_MSG },
      { name: 'a non-numeric weight', line: { id: 'a', reps: 5, weight: 'heavy' }, message: WEIGHT_MSG },
    ])('refuses $name with its own message and writes nothing', ({ line, message }) => {
      const repo = makeRepo()
      const useCase = logWorkoutUseCase(repo)

      expect(thrownMessage(() => useCase.execute(1, 5, '2025-01-01', [line] as unknown as WorkoutSet[]))).toBe(message)
      untouchedRepo(repo)
    })
  })

  describe('the fold, on the create path', () => {
    it.each([
      {
        name: 'sums the counts of two matching lines',
        input: [
          { id: 'a', reps: 5, weight: 100, count: 2 },
          { id: 'b', reps: 5, weight: 100, count: 3 },
        ],
        expected: [{ id: 'a', reps: 5, weight: 100, count: 5 }],
      },
      {
        name: 'counts a blank line as one, never zero',
        input: [
          { id: 'a', reps: 5, weight: 100 },
          { id: 'b', reps: 5, weight: 100 },
        ],
        expected: [{ id: 'a', reps: 5, weight: 100, count: 2 }],
      },
      {
        name: 'leaves different work unfolded',
        input: [
          { id: 'a', reps: 5, weight: 100 },
          { id: 'b', reps: 8, weight: 60 },
        ],
        expected: [
          { id: 'a', reps: 5, weight: 100, count: 1 },
          { id: 'b', reps: 8, weight: 60, count: 1 },
        ],
      },
      {
        name: 'keeps a legal count verbatim',
        input: [{ id: 'a', reps: 5, weight: 135, count: 3 }],
        expected: [{ id: 'a', reps: 5, weight: 135, count: 3 }],
      },
      {
        name: 'floors a fractional count',
        input: [{ id: 'a', reps: 5, weight: 100, count: 2.7 }],
        expected: [{ id: 'a', reps: 5, weight: 100, count: 2 }],
      },
    ])('hands the repository $name', ({ input, expected }) => {
      const repo = makeRepo()
      repo.findByDateAndExercise.mockReturnValue(undefined)
      const useCase = logWorkoutUseCase(repo)

      useCase.execute(1, 5, '2025-01-01', input)

      expect(repo.create).toHaveBeenCalledTimes(1)
      expect(repo.create.mock.calls[0][0].sets).toEqual(expected)
      expect(repo.update).not.toHaveBeenCalled()
    })

    it('hands the repository a new array, never the caller’s', () => {
      const repo = makeRepo()
      repo.findByDateAndExercise.mockReturnValue(undefined)
      const input: WorkoutSet[] = [
        { id: 'a', reps: 5, weight: 100, count: 2 },
        { id: 'b', reps: 5, weight: 100, count: 3 },
      ]
      const useCase = logWorkoutUseCase(repo)

      useCase.execute(1, 5, '2025-01-01', input)

      expect(repo.create.mock.calls[0][0].sets).not.toBe(input)
    })

    it('leaves the caller’s array untouched', () => {
      const repo = makeRepo()
      repo.findByDateAndExercise.mockReturnValue(undefined)
      const input: WorkoutSet[] = [
        { id: 'a', reps: 5, weight: 100, count: 2 },
        { id: 'b', reps: 5, weight: 100, count: 3 },
      ]
      const snapshot = JSON.parse(JSON.stringify(input))
      const useCase = logWorkoutUseCase(repo)

      useCase.execute(1, 5, '2025-01-01', input)

      expect(input).toEqual(snapshot)
    })

    it('still carries userId, exerciseId and date around the collapsed sets', () => {
      const repo = makeRepo()
      repo.findByDateAndExercise.mockReturnValue(undefined)
      const useCase = logWorkoutUseCase(repo)

      useCase.execute(1, 5, '2025-01-01', [
        { id: 'a', reps: 5, weight: 100, count: 2 },
        { id: 'b', reps: 5, weight: 100, count: 3 },
      ])

      expect(repo.create).toHaveBeenCalledWith({
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [{ id: 'a', reps: 5, weight: 100, count: 5 }],
      })
    })
  })

  describe('the fold, on the update path', () => {
    it('replaces the found log’s sets with the collapsed array', () => {
      const repo = makeRepo()
      repo.findByDateAndExercise.mockReturnValue({
        id: 7,
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [{ id: 'z', reps: 12, weight: 200, count: 4 }],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      })
      repo.update.mockReturnValue({
        id: 7,
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [{ id: 'a', reps: 5, weight: 100, count: 5 }],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      })
      const useCase = logWorkoutUseCase(repo)

      useCase.execute(1, 5, '2025-01-01', [
        { id: 'a', reps: 5, weight: 100, count: 2 },
        { id: 'b', reps: 5, weight: 100, count: 3 },
      ])

      expect(repo.update).toHaveBeenCalledTimes(1)
      expect(repo.update).toHaveBeenCalledWith(7, [{ id: 'a', reps: 5, weight: 100, count: 5 }])
      expect(repo.create).not.toHaveBeenCalled()
    })
  })
})

// Logging a set is the only thing that ends a cleared day, so the marker for the
// exact (userId, date) he just logged against has to go — after the write, never
// before it, and never at the cost of the set itself. These cases pin that one
// branch and nothing above it: the upsert, the fold and the refusals are the
// block above's job, and `unmark`'s own behaviour against a real database is
// cleared-day-repo-impl.spec.ts's.
describe('logWorkoutUseCase — cleared-day marker removal', () => {
  const ONE_SET: WorkoutSet = { id: 's1', reps: 5, weight: 100 }
  const THREE_DIFFERENT_SETS: WorkoutSet[] = [
    { id: 'a', reps: 5, weight: 100 },
    { id: 'b', reps: 8, weight: 60 },
    { id: 'c', reps: 3, weight: 140 },
  ]

  afterEach(() => {
    vi.useRealTimers()
  })

  it('removes the marker for the logged (userId, date) after creating a log', () => {
    const { repo, clearedDayRepo } = makeLoggedRepos()

    logWorkoutUseCase(repo, clearedDayRepo).execute(1, 5, LOGGED_DATE, [ONE_SET])

    expect(repo.create).toHaveBeenCalledTimes(1)
    expect(clearedDayRepo.unmark).toHaveBeenCalledTimes(1)
    expect(clearedDayRepo.unmark).toHaveBeenCalledWith(1, LOGGED_DATE)
  })

  it('removes the marker for the logged (userId, date) after updating a log', () => {
    const { repo, clearedDayRepo } = makeLoggedRepos({ existing: makeSavedLog({ id: 7 }) })

    logWorkoutUseCase(repo, clearedDayRepo).execute(1, 5, LOGGED_DATE, [ONE_SET])

    expect(repo.update).toHaveBeenCalledTimes(1)
    expect(clearedDayRepo.unmark).toHaveBeenCalledTimes(1)
    expect(clearedDayRepo.unmark).toHaveBeenCalledWith(1, LOGGED_DATE)
  })

  it('removes the marker only once the create has landed', () => {
    const { log, repo, clearedDayRepo } = makeLoggedRepos()

    logWorkoutUseCase(repo, clearedDayRepo).execute(1, 5, LOGGED_DATE, [ONE_SET])

    expect(log).toEqual(['findByDateAndExercise', 'create', 'unmark'])
  })

  it('removes the marker only once the update has landed', () => {
    const { log, repo, clearedDayRepo } = makeLoggedRepos({ existing: makeSavedLog({ id: 7 }) })

    logWorkoutUseCase(repo, clearedDayRepo).execute(1, 5, LOGGED_DATE, [ONE_SET])

    expect(log).toEqual(['findByDateAndExercise', 'update', 'unmark'])
  })

  it('still writes the log when no cleared-day repository was supplied', () => {
    const { repo } = makeLoggedRepos()
    const useCase = logWorkoutUseCase(repo)

    expect(() => useCase.execute(1, 5, LOGGED_DATE, [ONE_SET])).not.toThrow()
    expect(repo.create).toHaveBeenCalledTimes(1)
  })

  it('returns the repository’s own object when no cleared-day repository was supplied', () => {
    const { repo, saved } = makeLoggedRepos({ existing: makeSavedLog({ id: 7 }) })
    const useCase = logWorkoutUseCase(repo)

    expect(useCase.execute(1, 5, LOGGED_DATE, [ONE_SET])).toBe(saved)
  })

  it.each([
    { name: 'an Error', failure: new Error('SQLITE_BUSY') },
    { name: 'a non-Error', failure: 'SQLITE_BUSY' },
  ])('hands back the saved log when unmark throws $name', ({ failure }) => {
    const { repo, clearedDayRepo, saved } = makeLoggedRepos({
      throwOn: { method: 'unmark', error: failure },
    })

    const result = logWorkoutUseCase(repo, clearedDayRepo).execute(1, 5, LOGGED_DATE, [ONE_SET])

    expect(result).toBe(saved)
    expect(clearedDayRepo.unmark).toHaveBeenCalledTimes(1)
  })

  it.each([
    { name: 'create', existing: undefined },
    { name: 'update', existing: makeSavedLog({ id: 7 }) },
  ])('leaves the marker standing when $name fails', ({ existing }) => {
    const { repo, clearedDayRepo } = makeLoggedRepos({
      existing,
      throwOn: { method: existing ? 'update' : 'create' },
    })
    const useCase = logWorkoutUseCase(repo, clearedDayRepo)

    expect(() => useCase.execute(1, 5, LOGGED_DATE, [ONE_SET])).toThrow(WRITE_FAILURE_MESSAGE)
    expect(clearedDayRepo.unmark).not.toHaveBeenCalled()
  })

  it('never touches the marker when the row vanished before the update landed', () => {
    const { log, repo, clearedDayRepo } = makeLoggedRepos({ existing: makeSavedLog({ id: 7 }) })
    repo.update.mockImplementationOnce(() => {
      log.push('update')
      return undefined
    })
    const useCase = logWorkoutUseCase(repo, clearedDayRepo)

    expect(() => useCase.execute(1, 5, LOGGED_DATE, [ONE_SET])).toThrow('Workout log not found')
    expect(repo.update).toHaveBeenCalledTimes(1)
    expect(clearedDayRepo.unmark).not.toHaveBeenCalled()
    expect(log).toEqual(['findByDateAndExercise', 'update'])
  })

  it('forwards the caller’s date, never a date read off the clock', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(`${CLOCK_TODAY}T12:00:00.000Z`))
    const { repo, clearedDayRepo } = makeLoggedRepos()

    logWorkoutUseCase(repo, clearedDayRepo).execute(1, 5, PAST_DATE, [ONE_SET])

    expect(clearedDayRepo.unmark).toHaveBeenCalledWith(1, PAST_DATE)
    expect(clearedDayRepo.unmark).not.toHaveBeenCalledWith(1, CLOCK_TODAY)
  })

  it('forwards the caller’s userId, never a hard-coded one', () => {
    const { repo, clearedDayRepo } = makeLoggedRepos()

    logWorkoutUseCase(repo, clearedDayRepo).execute(9, 5, LOGGED_DATE, [ONE_SET])

    expect(clearedDayRepo.unmark).toHaveBeenCalledWith(9, LOGGED_DATE)
  })

  it.each([
    { name: 'no sets at all', sets: [] as WorkoutSet[], message: EMPTY_MSG },
    {
      name: 'a negative weight',
      sets: [{ id: 's1', reps: 5, weight: -10 }] as WorkoutSet[],
      message: WEIGHT_MSG,
    },
  ])('never touches the marker when $name is refused', ({ sets, message }) => {
    const { repo, clearedDayRepo } = makeLoggedRepos()
    const useCase = logWorkoutUseCase(repo, clearedDayRepo)

    expect(thrownMessage(() => useCase.execute(1, 5, LOGGED_DATE, sets))).toBe(message)
    expect(repo.findByDateAndExercise).not.toHaveBeenCalled()
    expect(clearedDayRepo.unmark).not.toHaveBeenCalled()
  })

  it('only ever removes a marker, never reads or writes one', () => {
    const { repo, clearedDayRepo } = makeLoggedRepos()

    logWorkoutUseCase(repo, clearedDayRepo).execute(1, 5, LOGGED_DATE, [ONE_SET])

    expect(clearedDayRepo.unmark).toHaveBeenCalledTimes(1)
    expect(clearedDayRepo.find).not.toHaveBeenCalled()
    expect(clearedDayRepo.mark).not.toHaveBeenCalled()
  })

  it('removes the marker once for a card of several sets', () => {
    const { repo, clearedDayRepo } = makeLoggedRepos()

    logWorkoutUseCase(repo, clearedDayRepo).execute(1, 5, LOGGED_DATE, THREE_DIFFERENT_SETS)

    expect(repo.create).toHaveBeenCalledTimes(1)
    expect(clearedDayRepo.unmark).toHaveBeenCalledTimes(1)
  })
})
