import { describe, it, expect } from 'vitest'
import {
  parseUserIdCookie,
  type UserIdCookieVerdict,
} from '@/features/user/parse-user-id-cookie'

const verdictAbsentCases: Array<{ name: string; input: unknown }> = [
  { name: 'undefined', input: undefined },
  { name: 'null at runtime', input: null },
]

const verdictEmptyCases = [
  { name: 'an empty string', input: '' },
  { name: 'three spaces', input: '   ' },
  { name: 'a lone tab', input: '\t' },
  { name: 'a lone newline', input: '\n' },
]

const verdictValidCases = [
  { name: 'a single digit', input: '1', userId: 1 },
  { name: 'a multi-digit id', input: '42', userId: 42 },
  { name: 'digits wrapped in spaces', input: ' 42 ', userId: 42 },
  { name: 'leading zeros', input: '007', userId: 7 },
  { name: 'the last safe integer', input: '9007199254740991', userId: Number.MAX_SAFE_INTEGER },
]

const verdictMalformedCases = [
  { name: 'letters only', input: 'abc' },
  { name: 'digits then letters', input: '12abc' },
  { name: 'letters then digits', input: 'abc12' },
  { name: 'a negative id', input: '-5' },
  { name: 'an explicitly positive id', input: '+5' },
  { name: 'zero, which is not a commander anyone could have chosen', input: '0' },
  { name: 'a decimal', input: '1.5' },
  { name: 'exponent notation', input: '1e3' },
  { name: 'hexadecimal notation', input: '0x1f' },
  { name: 'an interior space', input: '5 5' },
  { name: 'the literal Infinity', input: 'Infinity' },
  { name: 'the first unsafe integer', input: '9007199254740992' },
  { name: 'a far too large digit run', input: '99999999999999999999' },
  { name: 'the literal word undefined', input: 'undefined' },
  { name: 'the literal word null', input: 'null' },
  { name: 'Arabic-Indic digits', input: '١٢٣' },
]

const verdictNonStringCases: Array<{ name: string; input: unknown }> = [
  { name: 'the number 42, which Number() would accept', input: 42 },
  { name: 'the number -5', input: -5 },
  { name: 'the number 1.5', input: 1.5 },
  { name: 'NaN', input: Number.NaN },
  { name: 'Infinity', input: Number.POSITIVE_INFINITY },
  { name: 'the boolean true', input: true },
  { name: 'the boolean false', input: false },
  { name: 'a plain object', input: {} },
  { name: 'an array', input: [] },
  { name: 'a function', input: () => 42 },
  { name: 'a symbol', input: Symbol('42') },
]

const everyClassifiableInput: unknown[] = [
  ...verdictAbsentCases.map((c) => c.input),
  ...verdictEmptyCases.map((c) => c.input),
  ...verdictValidCases.map((c) => c.input),
  ...verdictMalformedCases.map((c) => c.input),
  ...verdictNonStringCases.map((c) => c.input),
]

const FOUR_VERDICTS = ['valid', 'absent', 'empty', 'malformed'] as const

describe('parseUserIdCookie', () => {
  describe('no saved choice', () => {
    it.each(verdictAbsentCases)('returns absent for $name', ({ input }) => {
      expect(parseUserIdCookie(input as string | undefined | null)).toEqual({ status: 'absent' })
    })
  })

  describe('a saved choice that holds nothing', () => {
    it.each(verdictEmptyCases)('returns empty for $name', ({ input }) => {
      expect(parseUserIdCookie(input)).toEqual({ status: 'empty' })
    })
  })

  describe('a saved choice that names an id', () => {
    it.each(verdictValidCases)(
      'returns valid with userId $userId for $name',
      ({ input, userId }) => {
        expect(parseUserIdCookie(input)).toEqual({ status: 'valid', userId })
      },
    )
  })

  describe('a saved choice that is not an id', () => {
    it.each(verdictMalformedCases)('returns malformed for $name', ({ input }) => {
      expect(parseUserIdCookie(input)).toEqual({ status: 'malformed' })
    })

    it('refuses a run mixing non-ASCII digits with ASCII ones', () => {
      expect(parseUserIdCookie('١٢٣4')).toEqual({ status: 'malformed' })
      expect(parseUserIdCookie('4١٢٣')).toEqual({ status: 'malformed' })
    })
  })

  describe('a value that was never a string', () => {
    it.each(verdictNonStringCases)('returns malformed for $name', ({ input }) => {
      expect(parseUserIdCookie(input as string | undefined | null)).toEqual({
        status: 'malformed',
      })
    })
  })

  describe('the total-function contract', () => {
    const named = everyClassifiableInput.map((input) => ({ name: describeInput(input), input }))

    it.each(named)('never throws for $name', ({ input }) => {
      expect(() => parseUserIdCookie(input as string | undefined | null)).not.toThrow()
    })

    it.each(named)('answers one of the four verdicts for $name', ({ input }) => {
      const verdict: UserIdCookieVerdict = parseUserIdCookie(input as string | undefined | null)

      expect(verdict).toBeInstanceOf(Object)
      expect(verdict).toHaveProperty('status')
      expect(FOUR_VERDICTS).toContain(verdict.status)
    })

    it('does not throw on an arbitrary string', () => {
      expect(() => parseUserIdCookie('anything')).not.toThrow()
    })
  })
})

function describeInput(input: unknown): string {
  if (input === undefined) return 'undefined'
  if (input === null) return 'null'
  if (typeof input === 'string') return `the string '${input.replace(/\s/g, ' ')}'`
  if (typeof input === 'symbol') return 'a symbol'
  if (typeof input === 'function') return 'a function'
  if (Array.isArray(input)) return 'an array'
  if (typeof input === 'object') return `an instance of ${input.constructor.name}`
  return `the ${typeof input} ${String(input)}`
}
