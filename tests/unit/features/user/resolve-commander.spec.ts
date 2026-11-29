import { describe, it, expect, vi } from 'vitest'
import {
  createResolveCommander,
  type ResolveCommanderDeps,
} from '@/features/user/resolve-commander'
import type { User } from '@/features/user/user-entity'

type Reader = () => string | undefined | Promise<string | undefined>
type Finder = (id: number) => User | undefined

function commander(id: number, name = 'Bruno'): User {
  return { id: { value: id }, name }
}

function makeDeps(reader: Reader, finder: Finder = () => undefined) {
  const readUserIdCookie = vi.fn(reader)
  const findUserById = vi.fn(finder)
  const deps: ResolveCommanderDeps = { readUserIdCookie, findUserById }

  return { deps, readUserIdCookie, findUserById }
}

const UNREADABLE_COOKIES = [
  { name: 'an empty string', raw: '' },
  { name: 'a whitespace-only string', raw: '   ' },
  { name: 'letters', raw: 'abc' },
  { name: 'a negative id', raw: '-5' },
  { name: 'exponent notation', raw: '1e3' },
  { name: 'a digit run beyond the safe integer range', raw: '99999999999999999999' },
]

const IDENTIFIED_COOKIES = [
  { name: 'a plain id', raw: '7' },
  { name: 'an id padded with spaces', raw: ' 7 ' },
  { name: 'an id with leading zeros', raw: '007' },
]

describe('createResolveCommander', () => {
  describe('no commander was ever chosen', () => {
    it('reports no-choice when the saved value is absent', async () => {
      const { deps, findUserById } = makeDeps(() => undefined)

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'unidentified',
        reason: 'no-choice',
      })
      expect(findUserById).not.toHaveBeenCalled()
    })
  })

  describe('the saved value cannot be read as an id', () => {
    it.each(UNREADABLE_COOKIES)('reports unreadable for $name', async ({ raw }) => {
      const { deps, findUserById } = makeDeps(() => raw)

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'unidentified',
        reason: 'unreadable',
      })
      expect(findUserById).not.toHaveBeenCalled()
    })
  })

  describe('the chosen commander no longer exists', () => {
    it('reports deleted when the lookup finds nobody', async () => {
      const { deps, findUserById } = makeDeps(() => '7', () => undefined)

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'unidentified',
        reason: 'deleted',
      })
      expect(findUserById).toHaveBeenCalledTimes(1)
      expect(findUserById).toHaveBeenCalledWith(7)
    })

    it('reports deleted for a saved zero rather than treating it as no choice', async () => {
      const { deps, findUserById } = makeDeps(() => '0', () => undefined)

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'unidentified',
        reason: 'deleted',
      })
      expect(findUserById).toHaveBeenCalledWith(0)
    })
  })

  describe('the chosen commander is found', () => {
    it.each(IDENTIFIED_COOKIES)('identifies the commander for $name', async ({ raw }) => {
      const { deps } = makeDeps(() => raw, () => commander(7, 'Bruno'))

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'identified',
        userId: 7,
        name: 'Bruno',
      })
    })

    it('passes the parsed id to the lookup as a number', async () => {
      const { deps, findUserById } = makeDeps(() => '007', () => commander(7, 'Bruno'))

      await createResolveCommander(deps).execute()

      expect(findUserById).toHaveBeenCalledTimes(1)
      expect(findUserById).toHaveBeenCalledWith(7)
      expect(findUserById.mock.calls[0][0]).toBeTypeOf('number')
    })

    it('carries the name the record holds', async () => {
      const { deps } = makeDeps(() => '12', () => commander(12, 'Astrid'))

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'identified',
        userId: 12,
        name: 'Astrid',
      })
    })
  })

  describe('the id comes from the record, never from the cookie', () => {
    it('reports the record id when it agrees with the cookie', async () => {
      const { deps } = makeDeps(() => '3', () => commander(3, 'X'))

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'identified',
        userId: 3,
        name: 'X',
      })
    })

    it('reports the record id when the record contradicts the cookie', async () => {
      const { deps } = makeDeps(() => '3', () => commander(99, 'X'))

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'identified',
        userId: 99,
        name: 'X',
      })
    })
  })

  describe('the lookup fails', () => {
    it('reports unreadable instead of rejecting when the lookup throws an Error', async () => {
      const { deps } = makeDeps(() => '7', () => {
        throw new Error('SQLITE_BUSY')
      })

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'unidentified',
        reason: 'unreadable',
      })
    })

    it('reports unreadable instead of rejecting when the lookup throws a non-Error', async () => {
      const { deps } = makeDeps(() => '7', () => {
        throw 'boom'
      })

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'unidentified',
        reason: 'unreadable',
      })
    })
  })

  describe('the async contract', () => {
    it('awaits a reader that returns a promise', async () => {
      const { deps } = makeDeps(async () => '7', () => commander(7, 'Bruno'))

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'identified',
        userId: 7,
        name: 'Bruno',
      })
    })

    it('returns a promise even when every dependency is synchronous', () => {
      const { deps } = makeDeps(() => '7', () => commander(7, 'Bruno'))

      const pending = createResolveCommander(deps).execute()

      expect(typeof pending.then).toBe('function')
    })
  })

  describe('call discipline', () => {
    it('reads the saved choice exactly once per execute', async () => {
      const { deps, readUserIdCookie } = makeDeps(() => '7', () => commander(7, 'Bruno'))

      await createResolveCommander(deps).execute()

      expect(readUserIdCookie).toHaveBeenCalledTimes(1)
    })

    it('reads the saved choice once per execute across repeated calls', async () => {
      const { deps, readUserIdCookie } = makeDeps(() => '7', () => commander(7, 'Bruno'))

      const resolver = createResolveCommander(deps)
      await resolver.execute()
      await resolver.execute()

      expect(readUserIdCookie).toHaveBeenCalledTimes(2)
    })

    it('never reaches the database for a saved value that is not an id', async () => {
      const { deps, findUserById } = makeDeps(() => 'abc')

      await createResolveCommander(deps).execute()

      expect(findUserById).not.toHaveBeenCalled()
    })

    it('reaches the database exactly once when the saved value is an id', async () => {
      const { deps, findUserById } = makeDeps(() => '7', () => commander(7, 'Bruno'))

      await createResolveCommander(deps).execute()

      expect(findUserById).toHaveBeenCalledTimes(1)
    })
  })

  describe('nothing is cached between calls', () => {
    it('re-resolves the same verdict on a second execute of one factory', async () => {
      const { deps, findUserById } = makeDeps(() => '7', () => commander(7, 'Bruno'))

      const resolver = createResolveCommander(deps)
      const first = await resolver.execute()
      const second = await resolver.execute()

      expect(first).toEqual({ status: 'identified', userId: 7, name: 'Bruno' })
      expect(second).toEqual(first)
      expect(findUserById).toHaveBeenCalledTimes(2)
    })
  })
})
