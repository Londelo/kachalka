import { describe, it, expect } from 'vitest'
import {
  identified,
  unidentified,
  isIdentified,
  isUnidentified,
} from '@/features/user/commander-identity'

function tryMutate(target: object, key: string, value: unknown): void {
  try {
    Object.assign(target, { [key]: value })
  } catch {
    /* a frozen object refuses the write outright; the value is unchanged either way */
  }
}

describe('isIdentified / isUnidentified', () => {
  it('classifies an identified identity', () => {
    const identity = identified(1, 'Bruno')

    expect(isIdentified(identity)).toBe(true)
    expect(isUnidentified(identity)).toBe(false)
  })

  it.each([
    { name: 'no-choice', reason: 'no-choice' as const },
    { name: 'deleted', reason: 'deleted' as const },
    { name: 'unreadable', reason: 'unreadable' as const },
    { name: 'lookup-failed', reason: 'lookup-failed' as const },
  ])('classifies an unidentified identity, $name', ({ reason }) => {
    const identity = unidentified(reason)

    expect(isIdentified(identity)).toBe(false)
    expect(isUnidentified(identity)).toBe(true)
  })

  it('reports exactly one case as true for every identity', () => {
    const identities = [
      identified(1, 'Bruno'),
      unidentified('no-choice'),
      unidentified('lookup-failed'),
    ]

    for (const identity of identities) {
      expect(Number(isIdentified(identity)) + Number(isUnidentified(identity))).toBe(1)
    }
  })

  it('narrows so the identified fields are reachable under isIdentified', () => {
    const identity = identified(7, 'Bruno')

    if (!isIdentified(identity)) {
      throw new Error('expected an identified identity')
    }

    expect(identity.userId).toBe(7)
    expect(identity.name).toBe('Bruno')
  })

  it('narrows so the reason is reachable under isUnidentified', () => {
    const identity = unidentified('lookup-failed')

    if (!isUnidentified(identity)) {
      throw new Error('expected an unidentified identity')
    }

    expect(identity.reason).toBe('lookup-failed')
  })
})

describe('identified', () => {
  const rejectedCases = [
    { label: 'an empty name', userId: 1, name: '' },
    { label: 'a zero id', userId: 0, name: 'Bruno' },
    { label: 'a negative id', userId: -1, name: 'Bruno' },
    { label: 'a non-integer id', userId: 1.5, name: 'Bruno' },
    { label: 'a non-string name', userId: 1, name: 42 as unknown as string },
  ]

  it.each(rejectedCases)('throws for $label', ({ userId, name }) => {
    expect(() => identified(userId, name)).toThrow()
  })

  it('refuses a whitespace-only name', () => {
    expect(() => identified(1, '   ')).toThrow(
      'CommanderIdentity name must be a non-blank string',
    )
  })

  it('stores a whitespace-padded name verbatim while trimming only for the guard', () => {
    const identity = identified(1, '  Bruno ')

    if (identity.status !== 'identified') {
      throw new Error('expected an identified identity')
    }
    expect(identity.name).toBe('  Bruno ')
    expect(identity.name).not.toBe(identity.name.trim())
  })

  it('refuses a blank name without ever returning a value', () => {
    let threw = false
    let result: unknown = 'a value was returned'
    try {
      result = identified(1, '')
    } catch {
      threw = true
    }

    expect(threw).toBe(true)
    expect(result).toBe('a value was returned')
  })

  it('accepts the shortest legal name', () => {
    expect(identified(1, 'B')).toEqual({ status: 'identified', userId: 1, name: 'B' })
  })

  it('accepts the largest legal id', () => {
    expect(identified(Number.MAX_SAFE_INTEGER, 'Bruno')).toEqual({
      status: 'identified',
      userId: Number.MAX_SAFE_INTEGER,
      name: 'Bruno',
    })
  })

  it('returns a frozen object', () => {
    const identity = identified(1, 'Bruno')

    expect(Object.isFrozen(identity)).toBe(true)
    tryMutate(identity, 'name', 'Hacked')
    tryMutate(identity, 'status', 'unidentified')
    expect(identity).toEqual({ status: 'identified', userId: 1, name: 'Bruno' })
  })
})

describe('unidentified', () => {
  it.each([
    { name: 'no-choice', reason: 'no-choice' as const },
    { name: 'deleted', reason: 'deleted' as const },
    { name: 'unreadable', reason: 'unreadable' as const },
    { name: 'lookup-failed', reason: 'lookup-failed' as const },
  ])('builds the $name case', ({ reason }) => {
    expect(unidentified(reason)).toEqual({ status: 'unidentified', reason })
  })

  it('returns a frozen object', () => {
    const identity = unidentified('unreadable')

    expect(Object.isFrozen(identity)).toBe(true)
    tryMutate(identity, 'reason', 'lookup-failed')
    tryMutate(identity, 'status', 'identified')
    expect(identity).toEqual({ status: 'unidentified', reason: 'unreadable' })
  })
})
