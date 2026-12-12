import { describe, it, expect, vi, beforeEach } from 'vitest'
import { clearTodayUseCase } from '@/features/workout/clear-today'
import type { WorkoutRepository } from '@/features/workout/workout-repository'
import type { ClearedDayRepository } from '@/features/workout/cleared-day-repository'
import type { WorkoutLog } from '@/features/workout/types'

// Every mock here records itself onto a shared, ordered call log as well as
// counting its own calls. `toHaveBeenCalled()` proves a method ran; it proves
// nothing about *when*. The one thing this use case promises above its parts is
// the sequence — every delete before the marker — so the sequence is what the
// log asserts, whole, in one `toEqual`.
//
// The log is written by the single implementation each mock is built with, so a
// test that needs a return value or a throw supplies it through the factory's
// `impls` rather than `mockReturnValue`, which would replace the implementation
// and silently erase the recording.
type CallLog = string[]
type Impl = (...args: any[]) => unknown

function makeWorkoutRepo(log: CallLog, impls: Partial<Record<keyof WorkoutRepository, Impl>> = {}) {
  const method = (name: keyof WorkoutRepository, label?: (args: any[]) => string) => {
    const impl = impls[name]
    return vi.fn((...args: any[]) => {
      log.push(label ? label(args) : name)
      return impl?.(...args)
    })
  }

  return {
    findById: method('findById'),
    findByDateAndExercise: method('findByDateAndExercise'),
    findByDate: method('findByDate'),
    findAllByUser: method('findAllByUser'),
    create: method('create'),
    update: method('update'),
    delete: method('delete', (args) => `delete:${args[0]}`),
    findByDayOfWeek: method('findByDayOfWeek'),
    findLatestForExercise: method('findLatestForExercise'),
    findMostRecentSameWeekdayBefore: method('findMostRecentSameWeekdayBefore'),
    findHistoryByDate: method('findHistoryByDate'),
  } as unknown as any
}

function makeClearedDayRepo(log: CallLog, impls: Partial<Record<keyof ClearedDayRepository, Impl>> = {}) {
  const method = (name: keyof ClearedDayRepository) => {
    const impl = impls[name]
    return vi.fn((...args: any[]) => {
      log.push(name)
      return impl?.(...args)
    })
  }

  return {
    find: method('find'),
    mark: method('mark'),
    unmark: method('unmark'),
  } as unknown as any
}

function aLog(id: number): WorkoutLog {
  return {
    id,
    userId: 1,
    exerciseId: id * 10,
    date: '2026-12-05',
    sets: [{ id: `set-${id}`, reps: 5, weight: 100 }],
    createdAt: '2026-12-05T00:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z',
  }
}

// The three repository methods this use case is allowed to reach for. A refusal
// that leaves any of them untouched proves the throw happened before the store
// was opened — a malformed request must never half-clear a day.
function expectStoreNeverOpened(workout: any, cleared: any) {
  expect(workout.findByDate).not.toHaveBeenCalled()
  expect(workout.delete).not.toHaveBeenCalled()
  expect(cleared.mark).not.toHaveBeenCalled()
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('clearTodayUseCase', () => {
  describe('a day with logs on it', () => {
    it('deletes every log the date query returned, by id, and marks the day', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, { findByDate: () => [aLog(11), aLog(12), aLog(13)] })
      const cleared = makeClearedDayRepo(log)

      const result = clearTodayUseCase(cleared, workout).execute(1, '2026-12-05')

      expect(workout.delete).toHaveBeenCalledTimes(3)
      expect(workout.delete).toHaveBeenCalledWith(11)
      expect(workout.delete).toHaveBeenCalledWith(12)
      expect(workout.delete).toHaveBeenCalledWith(13)
      expect(cleared.mark).toHaveBeenCalledTimes(1)
      expect(cleared.mark).toHaveBeenCalledWith(1, '2026-12-05')
      expect(result).toEqual({ date: '2026-12-05', deletedCount: 3 })
    })

    it('asks the date query exactly once for exactly this commander on exactly this date', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, { findByDate: () => [aLog(11), aLog(12)] })
      const cleared = makeClearedDayRepo(log)

      clearTodayUseCase(cleared, workout).execute(1, '2026-12-05')

      expect(workout.findByDate).toHaveBeenCalledTimes(1)
      expect(workout.findByDate).toHaveBeenCalledWith(1, '2026-12-05')
    })

    it('writes the marker only after every delete has returned', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, { findByDate: () => [aLog(11), aLog(12), aLog(13)] })
      const cleared = makeClearedDayRepo(log)

      clearTodayUseCase(cleared, workout).execute(1, '2026-12-05')

      expect(log).toEqual(['findByDate', 'delete:11', 'delete:12', 'delete:13', 'mark'])
    })

    it('hands back exactly the two keys the caller reads, and no promise', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, { findByDate: () => [aLog(11), aLog(12), aLog(13)] })
      const cleared = makeClearedDayRepo(log)

      const result = clearTodayUseCase(cleared, workout).execute(1, '2026-12-05')

      expect(Object.keys(result)).toEqual(['date', 'deletedCount'])
      expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
      expect(typeof (result as unknown as Record<string, unknown>).then).toBe('undefined')
    })

    it('reaches for nothing beyond the two repositories it was handed', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, { findByDate: () => [aLog(11), aLog(12)] })
      const cleared = makeClearedDayRepo(log)

      clearTodayUseCase(cleared, workout).execute(1, '2026-12-05')

      expect(workout.findById).not.toHaveBeenCalled()
      expect(workout.findByDateAndExercise).not.toHaveBeenCalled()
      expect(workout.findAllByUser).not.toHaveBeenCalled()
      expect(workout.create).not.toHaveBeenCalled()
      expect(workout.update).not.toHaveBeenCalled()
      expect(workout.findByDayOfWeek).not.toHaveBeenCalled()
      expect(workout.findLatestForExercise).not.toHaveBeenCalled()
      expect(workout.findMostRecentSameWeekdayBefore).not.toHaveBeenCalled()
      expect(workout.findHistoryByDate).not.toHaveBeenCalled()
      expect(cleared.find).not.toHaveBeenCalled()
      expect(cleared.unmark).not.toHaveBeenCalled()
    })
  })

  describe('a day with nothing on it', () => {
    it('deletes nothing, still writes the marker, and reports zero without throwing', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, { findByDate: () => [] })
      const cleared = makeClearedDayRepo(log)

      const result = clearTodayUseCase(cleared, workout).execute(1, '2026-12-05')

      expect(workout.delete).not.toHaveBeenCalled()
      expect(cleared.mark).toHaveBeenCalledTimes(1)
      expect(cleared.mark).toHaveBeenCalledWith(1, '2026-12-05')
      expect(result).toEqual({ date: '2026-12-05', deletedCount: 0 })
      expect(log).toEqual(['findByDate', 'mark'])
    })
  })

  describe('a second clear of the same day', () => {
    it('succeeds twice and asks for the same marker twice — idempotence is the repository’s to hold', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, { findByDate: () => [aLog(11)] })
      const cleared = makeClearedDayRepo(log)
      const useCase = clearTodayUseCase(cleared, workout)

      const first = useCase.execute(1, '2026-12-05')
      const second = useCase.execute(1, '2026-12-05')

      expect(first).toEqual({ date: '2026-12-05', deletedCount: 1 })
      expect(second).toEqual({ date: '2026-12-05', deletedCount: 1 })
      expect(cleared.mark).toHaveBeenCalledTimes(2)
      expect(cleared.mark).toHaveBeenNthCalledWith(1, 1, '2026-12-05')
      expect(cleared.mark).toHaveBeenNthCalledWith(2, 1, '2026-12-05')
    })
  })

  describe('what the caller asked for is what gets used', () => {
    it('forwards a commander other than the first', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, { findByDate: () => [aLog(11)] })
      const cleared = makeClearedDayRepo(log)

      clearTodayUseCase(cleared, workout).execute(7, '2026-12-05')

      expect(workout.findByDate).toHaveBeenCalledWith(7, '2026-12-05')
      expect(cleared.mark).toHaveBeenCalledWith(7, '2026-12-05')
    })

    it('uses the date it was given verbatim, never a freshly computed today', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, { findByDate: () => [aLog(11)] })
      const cleared = makeClearedDayRepo(log)

      const result = clearTodayUseCase(cleared, workout).execute(1, '2025-03-09')

      expect(workout.findByDate).toHaveBeenCalledWith(1, '2025-03-09')
      expect(cleared.mark).toHaveBeenCalledWith(1, '2025-03-09')
      expect(result).toEqual({ date: '2025-03-09', deletedCount: 1 })
    })
  })

  describe('when the store fails', () => {
    it('aborts before the marker when a delete throws partway through', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, {
        findByDate: () => [aLog(11), aLog(12), aLog(13)],
        delete: (id) => {
          if (id === 12) {
            throw new Error('SQLITE_IOERR')
          }
        },
      })
      const cleared = makeClearedDayRepo(log)

      expect(() => clearTodayUseCase(cleared, workout).execute(1, '2026-12-05')).toThrow('SQLITE_IOERR')
      expect(cleared.mark).not.toHaveBeenCalled()
      expect(log).toEqual(['findByDate', 'delete:11', 'delete:12'])
    })

    it('aborts everything when the date query itself fails', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, {
        findByDate: () => {
          throw new Error('Database connection lost')
        },
      })
      const cleared = makeClearedDayRepo(log)

      expect(() => clearTodayUseCase(cleared, workout).execute(1, '2026-12-05')).toThrow('Database connection lost')
      expect(workout.delete).not.toHaveBeenCalled()
      expect(cleared.mark).not.toHaveBeenCalled()
      expect(log).toEqual(['findByDate'])
    })

    it('lets a failing marker surface rather than swallowing it', () => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, { findByDate: () => [aLog(11), aLog(12), aLog(13)] })
      const cleared = makeClearedDayRepo(log, {
        mark: () => {
          throw new Error('SQLITE_FULL')
        },
      })

      expect(() => clearTodayUseCase(cleared, workout).execute(1, '2026-12-05')).toThrow('SQLITE_FULL')
      expect(workout.delete).toHaveBeenCalledTimes(3)
      expect(log).toEqual(['findByDate', 'delete:11', 'delete:12', 'delete:13', 'mark'])
    })
  })

  describe('a request it refuses before opening the store', () => {
    // Only the two refusal *branches* live here — the id guard and the date
    // guard — with one case each side so a guard that stopped firing is caught.
    // The full calendar matrix behind these sentences is pinned in
    // cleared-day.spec.ts; re-running it here would test createClearedDayKey,
    // not this use case. What these four prove is only that the throw lands
    // before a repository is touched.
    it.each([
      { name: 'a commander id of zero', userId: 0, date: '2026-12-05', message: /positive integer/ },
      { name: 'a fractional commander id', userId: 1.5, date: '2026-12-05', message: /positive integer/ },
      { name: 'a thirteenth month', userId: 1, date: '2026-13-01', message: /calendar date/ },
      { name: 'the 29th of a non-leap February', userId: 1, date: '2026-02-29', message: /calendar date/ },
    ])('refuses $name and never opens the store', ({ userId, date, message }) => {
      const log: CallLog = []
      const workout = makeWorkoutRepo(log, { findByDate: () => [aLog(11)] })
      const cleared = makeClearedDayRepo(log)

      expect(() => clearTodayUseCase(cleared, workout).execute(userId, date)).toThrow(message)
      expectStoreNeverOpened(workout, cleared)
      expect(log).toEqual([])
    })
  })
})
