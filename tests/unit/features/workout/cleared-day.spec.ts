import { describe, it, expect } from 'vitest'
import { createClearedDayKey } from '@/features/workout/cleared-day'

// Two sentences are the whole outward surface of a rejection, so both are named
// once here and matched loosely — a substring, not the whole string — so that
// rewording an unrelated clause cannot fail the suite while the sentence a
// caller branches on still cannot change unnoticed.
const ID_MSG = /userId must be a positive integer/
const DATE_MSG = /date must be a valid YYYY-MM-DD calendar date/

const VALID_ID = 1
const VALID_DATE = '2026-12-05'

function keyOf(userId: number, date: string) {
  return createClearedDayKey(userId, date)
}

describe('createClearedDayKey', () => {
  describe('accepted keys', () => {
    const accepted: Array<[number, string, string]> = [
      [1, '2026-12-05', 'an ordinary day'],
      [42, '2024-02-29', '29 February in a leap year'],
      [1, '2000-02-29', '29 February in a century divisible by 400'],
      [1, '1900-02-28', '28 February in a century not divisible by 400'],
      [1, '2026-01-01', 'the lower day boundary'],
      [1, '2026-12-31', 'the upper day boundary'],
      [1, '2026-04-30', 'the last day of a 30-day month'],
      [1, '2026-01-31', 'the last day of a 31-day month'],
      [Number.MAX_SAFE_INTEGER, '2026-12-05', 'the largest safe integer id'],
    ]

    it.each(accepted)('returns the key for id %p and %s — %s', (userId, date, _why) => {
      expect(keyOf(userId, date)).toEqual({ userId, date })
    })
  })

  describe('the date', () => {
    describe('shape', () => {
      const malformed: Array<[string, string]> = [
        ['2026-2-3', 'unpadded'],
        ['20260203', 'no separators'],
        ['2026-02-03T00:00:00Z', 'a timestamp, not a date'],
        ['', 'empty'],
        ['2026-02-03 ', 'trailing whitespace'],
        ['not-a-date', 'not a date at all'],
      ]

      it.each(malformed)('rejects %s — %s', (date, _why) => {
        expect(() => keyOf(VALID_ID, date)).toThrow(DATE_MSG)
      })
    })

    describe('month range', () => {
      it('rejects a month above twelve', () => {
        expect(() => keyOf(VALID_ID, '2026-13-01')).toThrow(DATE_MSG)
      })

      it('rejects month zero', () => {
        expect(() => keyOf(VALID_ID, '2026-00-10')).toThrow(DATE_MSG)
      })
    })

    describe('day range', () => {
      const outOfRange: Array<[string, string]> = [
        ['2026-01-00', 'day zero in a 31-day month'],
        ['2026-01-32', 'one past the last day of a 31-day month'],
        ['2026-04-31', 'one past the last day of a 30-day month'],
        ['2026-02-30', 'one past the last day of a non-leap February'],
        ['2026-02-31', 'two past the last day of a non-leap February'],
      ]

      it.each(outOfRange)('rejects %s — %s', (date, _why) => {
        expect(() => keyOf(VALID_ID, date)).toThrow(DATE_MSG)
      })
    })

    describe('february and the leap-year rule', () => {
      it('rejects 29 February in an ordinary year', () => {
        expect(() => keyOf(VALID_ID, '2026-02-29')).toThrow(DATE_MSG)
      })

      it('rejects 29 February in a century not divisible by 400', () => {
        expect(() => keyOf(VALID_ID, '1900-02-29')).toThrow(DATE_MSG)
      })

      it('rejects 30 February even in a leap year, so the leap ceiling is exactly 29', () => {
        expect(() => keyOf(VALID_ID, '2024-02-30')).toThrow(DATE_MSG)
      })
    })

    // The days-in-month table is this function's own data, and a single wrong
    // entry is invisible to every case above: only months 1, 4, 12 and 2 have
    // their boundary pinned there. Each row below is the sole proof that one
    // remaining entry is right, so none of them is a duplicate of another.
    describe('every days-in-month table entry', () => {
      const boundaries: Array<[string, string]> = [
        ['2026-03-31', '2026-03-32'],
        ['2026-05-31', '2026-05-32'],
        ['2026-06-30', '2026-06-31'],
        ['2026-07-31', '2026-07-32'],
        ['2026-08-31', '2026-08-32'],
        ['2026-09-30', '2026-09-31'],
        ['2026-10-31', '2026-10-32'],
        ['2026-11-30', '2026-11-31'],
      ]

      it.each(boundaries)('accepts the last day %s', (lastDay) => {
        expect(keyOf(VALID_ID, lastDay)).toEqual({ userId: VALID_ID, date: lastDay })
      })

      it.each(boundaries)('rejects the day after the last day of %s', (_lastDay, dayAfter) => {
        expect(() => keyOf(VALID_ID, dayAfter)).toThrow(DATE_MSG)
      })
    })
  })

  describe('the id', () => {
    const rejected: Array<[number, string]> = [
      [0, 'zero'],
      [-1, 'negative'],
      [1.5, 'fractional'],
      [NaN, 'NaN'],
      [Infinity, 'positive infinity'],
      [-Infinity, 'negative infinity'],
    ]

    it.each(rejected)('rejects id %p — %s', (userId, _why) => {
      expect(() => keyOf(userId, VALID_DATE)).toThrow(ID_MSG)
    })
  })

  describe('order of the checks', () => {
    it('reports the id when both arguments are wrong', () => {
      expect(() => keyOf(0, 'nonsense')).toThrow(ID_MSG)
    })
  })

  describe('the returned key', () => {
    it('is frozen', () => {
      expect(Object.isFrozen(keyOf(VALID_ID, VALID_DATE))).toBe(true)
    })

    it('has exactly two own keys, in order', () => {
      expect(Object.keys(keyOf(VALID_ID, VALID_DATE))).toEqual(['userId', 'date'])
    })

    it('holds both arguments as primitives', () => {
      const key = keyOf(7, '2024-02-29')

      expect(key.userId).toBe(7)
      expect(typeof key.userId).toBe('number')
      expect(key.date).toBe('2024-02-29')
      expect(typeof key.date).toBe('string')
    })

    it('survives a JSON round trip unchanged', () => {
      const key = keyOf(VALID_ID, VALID_DATE)

      expect(JSON.parse(JSON.stringify(key))).toEqual({ userId: VALID_ID, date: VALID_DATE })
    })

    it('leaves both arguments untouched after a throwing call', () => {
      const userId = VALID_ID
      const date = '2026-02-30'

      expect(() => keyOf(userId, date)).toThrow(DATE_MSG)
      expect(userId).toBe(1)
      expect(date).toBe('2026-02-30')
    })
  })
})
