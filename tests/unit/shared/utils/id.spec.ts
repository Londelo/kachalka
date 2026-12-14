import { describe, it, expect } from 'vitest'
import { generateId } from '@/shared/utils/id'

const LOWERCASE_HEX = /^[0-9a-f]+$/

describe('generateId', () => {
  it('returns a non-empty string', () => {
    const id = generateId()

    expect(typeof id).toBe('string')
    expect(id.length).toBeGreaterThan(0)
  })

  it('returns only lowercase hex characters', () => {
    expect(generateId()).toMatch(LOWERCASE_HEX)
  })

  it('returns a different value on two consecutive calls', () => {
    expect(generateId()).not.toBe(generateId())
  })

  it('returns hex-shaped, every-distinct ids across a large batch, so it is not a constant', () => {
    const ids = Array.from({ length: 500 }, generateId)

    expect(new Set(ids).size).toBe(500)
    for (const id of ids) {
      expect(id).toMatch(LOWERCASE_HEX)
    }
  })

  it('never throws when called with no arguments, its only legal form', () => {
    expect(() => generateId()).not.toThrow()
  })
})
