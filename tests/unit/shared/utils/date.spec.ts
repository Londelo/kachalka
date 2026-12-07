import { describe, it, expect } from 'vitest'
import { formatDate, getTodayISO, getTodayLocalDate } from '@/shared/utils/date'

describe('formatDate', () => {
  it('formats a Date object to YYYY-MM-DD string', () => {
    const date = new Date(2025, 0, 6)
    const result = formatDate(date)

    expect(result).toBe('2025-01-06')
  })

  it('zero-pads single-digit months and days', () => {
    const date = new Date(2025, 2, 5)
    const result = formatDate(date)

    expect(result).toBe('2025-03-05')
  })

  it('handles leap year dates', () => {
    const date = new Date(2024, 1, 29)
    const result = formatDate(date)

    expect(result).toBe('2024-02-29')
  })

  it('returns empty string for undefined input', () => {
    expect(formatDate(undefined as unknown as Date)).toBe('')
  })
})

describe('getTodayISO', () => {
  it('returns today\'s date in YYYY-MM-DD format', () => {
    const result = getTodayISO()
    const today = new Date()
    const expected = formatDate(today)

    expect(result).toBe(expected)
  })

  it('matches YYYY-MM-DD format', () => {
    const result = getTodayISO()

    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

const localDayOf = (date: Date): string => {
  const y = String(date.getFullYear())
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

describe('getTodayLocalDate', () => {
  it.each([
    ['an ordinary mid-autumn day', () => new Date(2026, 10, 25), '2026-11-25'],
    ['a single-digit month and a single-digit day', () => new Date(2026, 0, 9), '2026-01-09'],
    ['a September single-digit month and day', () => new Date(2026, 8, 5), '2026-09-05'],
    ['a two-digit month and a two-digit day', () => new Date(2026, 11, 31), '2026-12-31'],
    ['a leap day', () => new Date(2024, 1, 29), '2024-02-29'],
  ])('renders %s as the local YYYY-MM-DD', (_label, makeDate, expected) => {
    expect(getTodayLocalDate(makeDate())).toBe(expected)
  })

  it('defaults to the current local day when called with no argument', () => {
    const expected = localDayOf(new Date())
    const result = getTodayLocalDate()

    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(result).toBe(expected)
  })

  it('returns the local day of a late-evening instant, read from that instant’s own local getters', () => {
    const date = new Date(2026, 10, 25, 23, 59, 59)

    expect(getTodayLocalDate(date)).toBe(localDayOf(date))
    expect(getTodayLocalDate(date)).toBe('2026-11-25')
  })

  it('returns the local day of an early-morning instant, read from that instant’s own local getters', () => {
    const date = new Date(2026, 10, 25, 0, 30, 0)

    expect(getTodayLocalDate(date)).toBe(localDayOf(date))
    expect(getTodayLocalDate(date)).toBe('2026-11-25')
  })

  it.each([0, 1, 5, 11, 13, 19, 22, 23])(
    'never drifts to a neighbouring day at local hour %i',
    (hour) => {
      const date = new Date(2026, 10, 25, hour, 30, 0)

      expect(getTodayLocalDate(date)).toBe('2026-11-25')
    },
  )

  it('leaves the UTC helpers untouched — getTodayISO still equals formatDate', () => {
    expect(getTodayISO()).toBe(formatDate(new Date()))
  })
})

const withTimeZone = <T>(timeZone: string, body: () => T): T => {
  const previous = process.env.TZ
  process.env.TZ = timeZone
  try {
    return body()
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
}

describe('getTodayLocalDate — year boundaries, output shape, and divergence from the UTC helpers', () => {
  it.each([
    ['noon on New Year Day', () => new Date(2026, 0, 1, 12, 0, 0), '2026-01-01'],
    ['the last second of New Year Eve', () => new Date(2026, 11, 31, 23, 59, 59), '2026-12-31'],
    ['local midnight exactly', () => new Date(2026, 11, 5, 0, 0, 0), '2026-12-05'],
    ['the first minute after local midnight', () => new Date(2026, 11, 5, 0, 1, 0), '2026-12-05'],
  ])('names %s as its own local day at a boundary instant', (_label, makeDate, expected) => {
    expect(getTodayLocalDate(makeDate())).toBe(expected)
  })

  it.each([
    ['a zone fourteen hours ahead of UTC', 'Pacific/Kiritimati', () => new Date(Date.UTC(2026, 11, 4, 12, 0, 0)), '2026-12-05', '2026-12-04'],
    ['a zone eleven hours behind UTC', 'Pacific/Midway', () => new Date(Date.UTC(2026, 11, 5, 5, 0, 0)), '2026-12-04', '2026-12-05'],
  ] as const)(
    'names the local calendar day in %s where the UTC read of the same instant names the day before it',
    (_label, timeZone, makeInstant, expectedLocal, expectedUTC) => {
      withTimeZone(timeZone, () => {
        expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(timeZone)
        const instant = makeInstant()

        expect(getTodayLocalDate(instant)).toBe(expectedLocal)
        expect(formatDate(instant)).toBe(expectedUTC)
        expect(getTodayLocalDate(instant)).not.toBe(formatDate(instant))
      })
    },
  )

  it('restores the runner timezone after a pinned case so later cases keep their ambient clock', () => {
    const before = process.env.TZ
    withTimeZone('Pacific/Kiritimati', () => undefined)

    expect(process.env.TZ).toBe(before)
  })

  it('returns exactly ten characters grouped four-two-two', () => {
    const result = getTodayLocalDate(new Date(2026, 11, 5, 12, 0, 0))

    expect(result).toHaveLength(10)
    expect(result.split('-')).toEqual(['2026', '12', '05'])
  })

  it('returns a primitive string, and equal inputs return equal strings', () => {
    const result = getTodayLocalDate(new Date(2026, 2, 5, 12, 0, 0))
    const again = getTodayLocalDate(new Date(2026, 2, 5, 12, 0, 0))

    expect(typeof result).toBe('string')
    expect(again).toBe(result)
  })

  it('names the same day whether the argument is omitted or new Date() is passed', () => {
    const start = new Date()
    const omitted = getTodayLocalDate()
    const explicit = getTodayLocalDate(new Date())
    const end = new Date()

    expect(omitted).toBe(explicit)
    expect([localDayOf(start), localDayOf(end)]).toContain(omitted)
  })

  it('renders NaN components rather than throwing for an Invalid Date', () => {
    expect(() => getTodayLocalDate(new Date('nonsense'))).not.toThrow()
    expect(getTodayLocalDate(new Date('nonsense'))).toBe('NaN-NaN-NaN')
  })
})
