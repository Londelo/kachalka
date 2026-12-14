import { describe, it, expect, vi, beforeEach } from 'vitest'
import { checkTodayClearedUseCase } from '@/features/workout/is-today-cleared'
import type { ClearedDay } from '@/features/workout/cleared-day'
import type { ClearedDayRepository } from '@/features/workout/cleared-day-repository'

// This use case has exactly one door out of itself — `find` — and the whole of
// its contract is what it answers with for each of the three things that door
// can do: hand back a row, hand back nothing, refuse to answer. So every case
// below is one of those three, plus the two refusals that happen before the
// door is even knocked on.
//
// `mark` and `unmark` are stubbed only so their silence is assertable: a use
// case that started writing the marker it is supposed to merely read would be a
// cleared day appearing out of a page view, and that is caught here, not in the
// browser.
function aMarker(overrides?: Partial<ClearedDay>): ClearedDay {
  return {
    id: 7,
    userId: 1,
    date: '2026-12-05',
    createdAt: '2026-12-05T00:00:00.000Z',
    ...overrides,
  }
}

type Impl = (...args: any[]) => unknown

function makeRepo(overrides?: Partial<Record<keyof ClearedDayRepository, Impl>>) {
  return {
    find: vi.fn(overrides?.find ?? (() => undefined)),
    mark: vi.fn(),
    unmark: vi.fn(),
  } as unknown as any
}

function ask(repo: any, userId = 1, date = '2026-12-05') {
  return checkTodayClearedUseCase(repo).execute(userId, date)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('checkTodayClearedUseCase', () => {
  describe('the verdict for what the store answered', () => {
    it('calls the day cleared when the marker row comes back', () => {
      const repo = makeRepo({ find: () => aMarker() })

      expect(ask(repo)).toEqual({ status: 'cleared' })
    })

    it('calls the day not cleared when no row comes back', () => {
      const repo = makeRepo({ find: () => undefined })

      expect(ask(repo)).toEqual({ status: 'not-cleared' })
    })

    // A driver that answers absence with `null` instead of `undefined` is still
    // reporting absence. Reading it as a failure would fail closed on an ordinary
    // day and leave the copy permanently switched off.
    it('calls the day not cleared when the store answers absence as null', () => {
      const repo = makeRepo({ find: () => null })

      expect(ask(repo)).toEqual({ status: 'not-cleared' })
    })
  })

  describe('when the store refuses to answer', () => {
    // Each of these calls `execute` directly: a rethrow would fail the case on
    // the spot, which is the whole of the "never rethrows" branch — a store that
    // is down is a condition to report, not an exception to propagate into the
    // page that only wanted to know whether it may fill itself.
    it('reports lookup-failed carrying the thrown message', () => {
      const repo = makeRepo({
        find: () => {
          throw new Error('SQLITE_BUSY')
        },
      })

      expect(ask(repo)).toEqual({ status: 'lookup-failed', error: 'SQLITE_BUSY' })
      expect(repo.find).toHaveBeenCalledTimes(1)
    })

    // Both of these pin the same fallback branch against the two refactors that
    // would silently break it: `String(e)` would leak `'boom'` as though it were
    // a message the app understood, and dropping the emptiness guard would hand
    // back `''` — a string, but one that tells the reader nothing happened.
    it.each([
      { name: 'a bare string', thrown: 'boom' },
      { name: 'an Error with an empty message', thrown: new Error('') },
    ])('reports lookup-failed with a non-empty fallback string when the store throws $name', ({ thrown }) => {
      const repo = makeRepo({
        find: () => {
          throw thrown
        },
      })

      const verdict = ask(repo)

      expect(verdict.status).toBe('lookup-failed')
      expect(typeof (verdict as { error?: unknown }).error).toBe('string')
      expect((verdict as { error: string }).error).toBe('Unknown error')
      expect((verdict as { error: string }).error.length).toBeGreaterThan(0)
    })
  })

  describe('the shape that makes the union safe to switch on', () => {
    // `error` is absent, not `undefined`: a caller asking `'error' in verdict`
    // must get the answer that matches the member it is holding, or a fail-closed
    // branch built on that question goes the wrong way.
    it.each([
      { name: 'cleared', find: () => aMarker() },
      { name: 'not-cleared', find: () => undefined },
    ])('the $name member carries exactly one key and no error key', ({ find }) => {
      const verdict = ask(makeRepo({ find }))

      expect(Object.keys(verdict)).toEqual(['status'])
      expect('error' in verdict).toBe(false)
      expect(Object.isFrozen(verdict)).toBe(true)
    })

    // Synchronous all three ways: a caller that had to await would be a caller
    // that could not answer the page's question during render.
    it.each([
      { name: 'a row comes back', find: () => aMarker(), status: 'cleared' },
      { name: 'no row comes back', find: () => undefined, status: 'not-cleared' },
      {
        name: 'the store throws',
        find: () => {
          throw new Error('SQLITE_BUSY')
        },
        status: 'lookup-failed',
      },
    ])('hands back a plain frozen value, never a promise, when $name', ({ find, status }) => {
      const verdict = ask(makeRepo({ find }))

      expect(verdict).not.toBeInstanceOf(Promise)
      expect(verdict.status).toBe(status)
      expect(Object.getPrototypeOf(verdict)).toBe(Object.prototype)
      expect(Object.isFrozen(verdict)).toBe(true)
    })
  })

  describe('what the caller asked for is what gets asked', () => {
    it('knocks on the store exactly once, for exactly this commander on exactly this date', () => {
      const repo = makeRepo({ find: () => aMarker() })

      ask(repo)

      expect(repo.find).toHaveBeenCalledTimes(1)
      expect(repo.find).toHaveBeenCalledWith(1, '2026-12-05')
    })

    // The clock is pinned to a date other than the one being asked about, so a
    // use case that quietly started computing "today" itself would be caught
    // rather than passing while asking about the wrong day.
    it('forwards both arguments verbatim, never a freshly computed today', () => {
      vi.useFakeTimers()
      try {
        vi.setSystemTime(new Date('2020-01-01T00:00:00Z'))
        const repo = makeRepo({ find: () => aMarker({ userId: 7, date: '2025-03-09' }) })

        const verdict = ask(repo, 7, '2025-03-09')

        expect(repo.find).toHaveBeenCalledWith(7, '2025-03-09')
        expect(verdict).toEqual({ status: 'cleared' })
      } finally {
        vi.useRealTimers()
      }
    })

    it('reaches for nothing but the read it was given', () => {
      const repo = makeRepo({ find: () => aMarker() })

      ask(repo)

      expect(repo.mark).not.toHaveBeenCalled()
      expect(repo.unmark).not.toHaveBeenCalled()
    })
  })

  describe('between calls', () => {
    // The copy asks once per arrival and a marker written in between has to be
    // seen, so a verdict memoised on the use case would keep filling a day the
    // commander cleared moments ago.
    it('asks the store again on the second call instead of reusing the first answer', () => {
      const repo = makeRepo()
      repo.find.mockReturnValueOnce(aMarker()).mockReturnValueOnce(undefined)
      const useCase = checkTodayClearedUseCase(repo)

      expect(useCase.execute(1, '2026-12-05')).toEqual({ status: 'cleared' })
      expect(useCase.execute(1, '2026-12-05')).toEqual({ status: 'not-cleared' })
      expect(repo.find).toHaveBeenCalledTimes(2)
    })
  })

  describe('a request it refuses before opening the store', () => {
    // Only the two refusal sources live here — the id guard and the date guard —
    // one case each side, so a guard that stopped firing is caught. The full
    // calendar matrix behind these sentences is pinned in cleared-day.spec.ts;
    // re-running it here would test createClearedDayKey, not this use case. What
    // these four prove is that the throw lands before the door is knocked on,
    // and that it surfaces as a throw rather than being folded into
    // lookup-failed — a typo in the caller must not become a transient-looking
    // "inject nothing" that hides the bug.
    it.each([
      { name: 'a commander id of zero', userId: 0, date: '2026-12-05', message: /positive integer/ },
      { name: 'a fractional commander id', userId: 1.5, date: '2026-12-05', message: /positive integer/ },
      { name: 'a thirteenth month', userId: 1, date: '2026-13-01', message: /calendar date/ },
      { name: 'the 30th of February', userId: 1, date: '2026-02-30', message: /calendar date/ },
    ])('refuses $name and never opens the store', ({ userId, date, message }) => {
      const repo = makeRepo({ find: () => aMarker() })

      expect(() => ask(repo, userId, date)).toThrow(message)
      expect(repo.find).not.toHaveBeenCalled()
      expect(repo.mark).not.toHaveBeenCalled()
      expect(repo.unmark).not.toHaveBeenCalled()
    })
  })
})
