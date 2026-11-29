import { describe, it, expect } from 'vitest'
import { formatError } from '@/shared/utils/format-error'

const STACK = expect.any(String)

function errorWith(fields: Record<string, unknown>): Error {
  const error = new Error('the store refused to answer')
  for (const [key, value] of Object.entries(fields)) {
    Object.defineProperty(error, key, { value, enumerable: false, configurable: true })
  }
  return error
}

function errorWithThrowingGetter(key: string): Error {
  const error = new Error('the store refused to answer')
  Object.defineProperty(error, key, {
    get() {
      throw new Error('hostile getter')
    },
    configurable: true,
  })
  return error
}

describe('formatError — a thrown value that is not an Error', () => {
  const cases: { label: string; thrown: unknown; message: string }[] = [
    { label: 'a string', thrown: 'boom', message: 'boom' },
    { label: 'an empty string', thrown: '', message: '' },
    { label: 'a number', thrown: 42, message: '42' },
    { label: 'a bigint', thrown: 10n, message: '10' },
    { label: 'a symbol', thrown: Symbol('s'), message: 'Symbol(s)' },
    { label: 'null', thrown: null, message: '[object Null]' },
    { label: 'undefined', thrown: undefined, message: 'undefined' },
    { label: 'a plain object', thrown: {}, message: '[object Object]' },
    { label: 'an array', thrown: [], message: '[object Array]' },
  ]

  it.each(cases)('describes $label as an UnknownError with only name and message', ({ thrown, message }) => {
    expect(formatError(thrown)).toStrictEqual({ name: 'UnknownError', message })
  })

  it('separates a thrown null from a thrown object rather than describing both alike', () => {
    expect(formatError(null).message).not.toBe(formatError({}).message)
  })

  it('ignores code, cause and stack carried by a non-Error thrown value', () => {
    const thrown = {
      message: 'not an error',
      code: 'SQLITE_BUSY',
      cause: new Error('inner'),
      stack: 'a trace',
    }

    expect(formatError(thrown)).toStrictEqual({
      name: 'UnknownError',
      message: '[object Object]',
    })
  })

  it('never calls a user-supplied toString on a thrown object', () => {
    const thrown = {
      toString() {
        throw new Error('hostile toString')
      },
    }

    expect(() => formatError(thrown)).not.toThrow()
    expect(formatError(thrown)).toStrictEqual({
      name: 'UnknownError',
      message: '[object Object]',
    })
  })

  it('describes a thrown function without throwing', () => {
    const out = formatError(function boom() {})

    expect(out.name).toBe('UnknownError')
    expect(typeof out.message).toBe('string')
  })
})

describe('formatError — an Error', () => {
  it('reports the name, message and stack of a plain Error and nothing else', () => {
    expect(formatError(new Error('boom'))).toStrictEqual({
      name: 'Error',
      message: 'boom',
      stack: STACK,
    })
  })

  it('reads the name from the instance rather than hardcoding Error', () => {
    class FenceFault extends Error {}
    const fault = new FenceFault('fence down')
    fault.name = 'FenceFault'

    expect(formatError(fault)).toStrictEqual({
      name: 'FenceFault',
      message: 'fence down',
      stack: STACK,
    })
  })

  it('omits stack rather than carrying it as undefined when the Error has none', () => {
    const error = new Error('boom')
    error.stack = undefined

    const out = formatError(error)

    expect(out).toStrictEqual({ name: 'Error', message: 'boom' })
    expect('stack' in out).toBe(false)
    expect(Object.keys(out)).toStrictEqual(['name', 'message'])
    expect(JSON.parse(JSON.stringify(out))).toStrictEqual({ name: 'Error', message: 'boom' })
  })

  it('carries every field the thrown value actually has, and no others', () => {
    const error = errorWith({ code: 'SQLITE_BUSY', cause: new TypeError('disk gone') })

    const out = formatError(error)

    expect(Object.keys(out).sort()).toStrictEqual(['cause', 'code', 'message', 'name', 'stack'])
  })
})

describe('formatError — code', () => {
  it('carries a string code verbatim, which is the whole point of the formatter', () => {
    expect(formatError(errorWith({ code: 'SQLITE_BUSY' }))).toStrictEqual({
      name: 'Error',
      message: 'the store refused to answer',
      stack: STACK,
      code: 'SQLITE_BUSY',
    })
  })

  it('reads a code defined on the prototype chain', () => {
    class DriverFault extends Error {
      get code(): string {
        return 'SQLITE_CANTOPEN'
      }
    }

    expect(formatError(new DriverFault('cannot open'))).toStrictEqual({
      name: 'Error',
      message: 'cannot open',
      stack: STACK,
      code: 'SQLITE_CANTOPEN',
    })
  })

  const notAStringCode: { label: string; code: unknown }[] = [
    { label: 'a numeric driver code', code: 14 },
    { label: 'a boolean', code: true },
    { label: 'null', code: null },
    { label: 'undefined', code: undefined },
    { label: 'an object', code: { value: 'SQLITE_BUSY' } },
    { label: 'an array', code: ['SQLITE_BUSY'] },
    { label: 'a function', code: () => 'SQLITE_BUSY' },
    { label: 'a symbol', code: Symbol('SQLITE_BUSY') },
  ]

  it.each(notAStringCode)('leaves code absent for $label rather than stringifying it', ({ code }) => {
    const out = formatError(errorWith({ code }))

    expect(out).toStrictEqual({
      name: 'Error',
      message: 'the store refused to answer',
      stack: STACK,
    })
    expect('code' in out).toBe(false)
  })

  it('leaves code absent when the Error has no code at all, so absence means not-a-driver-fault', () => {
    const out = formatError(new Error('boom'))

    expect('code' in out).toBe(false)
    expect(JSON.stringify(out)).not.toContain('code')
  })
})

describe('formatError — cause', () => {
  it('flattens an Error cause to its name and message', () => {
    expect(formatError(errorWith({ cause: new TypeError('disk gone') }))).toStrictEqual({
      name: 'Error',
      message: 'the store refused to answer',
      stack: STACK,
      cause: 'TypeError: disk gone',
    })
  })

  it('flattens only one level of cause', () => {
    const nested = new TypeError('disk gone')
    nested.cause = new RangeError('no such sector')

    const out = formatError(errorWith({ cause: nested }))

    expect(out.cause).toBe('TypeError: disk gone')
    expect(JSON.stringify(out)).not.toContain('no such sector')
  })

  const describableCause: { label: string; cause: unknown; described: string }[] = [
    { label: 'a string', cause: 'disk gone', described: 'disk gone' },
    { label: 'an empty string', cause: '', described: '' },
    { label: 'a number', cause: 7, described: '7' },
    { label: 'a bigint', cause: 7n, described: '7' },
    { label: 'a boolean', cause: false, described: 'false' },
  ]

  it.each(describableCause)('describes a $label cause', ({ cause, described }) => {
    expect(formatError(errorWith({ cause }))).toStrictEqual({
      name: 'Error',
      message: 'the store refused to answer',
      stack: STACK,
      cause: described,
    })
  })

  const undescribableCause: { label: string; cause: unknown }[] = [
    { label: 'an object', cause: { detail: 'disk gone' } },
    { label: 'an array', cause: ['disk gone'] },
    { label: 'null', cause: null },
    { label: 'undefined', cause: undefined },
    { label: 'a function', cause: () => 'disk gone' },
    { label: 'a symbol', cause: Symbol('disk gone') },
  ]

  it.each(undescribableCause)('leaves cause absent for $label', ({ cause }) => {
    const out = formatError(errorWith({ cause }))

    expect(out).toStrictEqual({
      name: 'Error',
      message: 'the store refused to answer',
      stack: STACK,
    })
    expect('cause' in out).toBe(false)
  })
})

describe('formatError — totality', () => {
  it('does not throw when code is a hostile getter', () => {
    const error = errorWithThrowingGetter('code')

    expect(() => formatError(error)).not.toThrow()
    expect(formatError(error)).toStrictEqual({
      name: 'Error',
      message: 'the store refused to answer',
      stack: STACK,
    })
  })

  it('does not throw when cause is a hostile getter', () => {
    const error = errorWithThrowingGetter('cause')

    expect(() => formatError(error)).not.toThrow()
    expect(formatError(error)).toStrictEqual({
      name: 'Error',
      message: 'the store refused to answer',
      stack: STACK,
    })
  })

  it('degrades a hostile code getter to the same result as an absent code', () => {
    const hostile = formatError(errorWithThrowingGetter('code'))
    const absent = formatError(new Error('the store refused to answer'))

    expect(Object.keys(hostile).sort()).toStrictEqual(['message', 'name', 'stack'])
    expect(hostile.name).toBe(absent.name)
    expect(hostile.message).toBe(absent.message)
  })
})
