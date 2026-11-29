import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import {
  createResolveCommander,
  type ResolveCommanderDeps,
} from '@/features/user/resolve-commander'
import type { User } from '@/features/user/user-entity'

// The three modules the composition root reaches outside itself. Mocked for the whole file:
// the pure core above imports none of them, so this only ever affects `resolveCommander` below.
const mockCookies = vi.fn()
const mockGetDatabase = vi.fn()
const mockCreateSqliteUserRepository = vi.fn()

vi.mock('next/headers', () => ({
  cookies: (...args: unknown[]) => mockCookies(...args),
}))
vi.mock('@/config/db', () => ({
  getDatabase: (...args: unknown[]) => mockGetDatabase(...args),
}))
vi.mock('@/features/user/user-repo-impl', () => ({
  createSqliteUserRepository: (...args: unknown[]) => mockCreateSqliteUserRepository(...args),
}))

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
  { name: 'zero, which is not a commander anyone could have chosen', raw: '0' },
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
    // The reason is 'lookup-failed', not 'unreadable': the saved value was readable and fine,
    // the store would not answer. Both still bounce, so the fail-closed claim these tests exist
    // for is the status, not the string.
    it('reports lookup-failed instead of rejecting when the lookup throws an Error', async () => {
      const { deps } = makeDeps(() => '7', () => {
        throw new Error('SQLITE_BUSY')
      })

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'unidentified',
        reason: 'lookup-failed',
      })
    })

    it('reports lookup-failed instead of rejecting when the lookup throws a non-Error', async () => {
      const { deps } = makeDeps(() => '7', () => {
        throw 'boom'
      })

      await expect(createResolveCommander(deps).execute()).resolves.toEqual({
        status: 'unidentified',
        reason: 'lookup-failed',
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

// ---------------------------------------------------------------------------
// The composition root
// ---------------------------------------------------------------------------
//
// Everything above hands `createResolveCommander` its dependencies. This block tests the
// exported `resolveCommander()` that src/app/layout.tsx calls on every request — the only code
// in the user slice that reads a cookie or touches the database. It is a wiring function, so
// these tests assert nothing about verdict *logic* (the core owns that above); they pin the
// things only the root can get wrong: which cookie it reads, that it awaits the store, that it
// extracts the repository method rather than binding it, that it builds the repository per call,
// and that it returns the core's verdict and nothing else.
// ---------------------------------------------------------------------------

const FAKE_DB = { kind: 'fake-database' }

// Spelled out rather than imported, because that is the point: this is the literal
// user-selection.client.tsx:23 writes, and the root's constant is not exported. A rename on one
// side alone makes the store lookup miss and the first test below fail.
const COOKIE_NAME = 'kachalka.userId'

function cookieStoreWith(saved: Record<string, string>) {
  return {
    get: vi.fn((name: string) =>
      Object.hasOwn(saved, name) ? { name, value: saved[name] } : undefined,
    ),
  }
}

// The store is handed back as a promise, the way next/headers hands it back: a root that dropped
// its `await cookies()` would call `.get` on a Promise and reject, so every case here covers it.
function arrangeCookie(value: string | undefined) {
  const store = cookieStoreWith(value === undefined ? {} : { [COOKIE_NAME]: value })
  mockCookies.mockResolvedValue(store)
  return store
}

function arrangeRepository(findById: (id: number) => User | undefined) {
  const findByIdSpy = vi.fn(findById)
  mockCreateSqliteUserRepository.mockReturnValue({ findById: findByIdSpy })
  return findByIdSpy
}

const callResolveCommander = async () =>
  (await import('@/features/user/user-server-actions')).resolveCommander()

const VERDICTS = [
  {
    name: 'a commander the store still holds',
    cookie: '7',
    findById: () => commander(7, 'Bruno'),
    expected: { status: 'identified', userId: 7, name: 'Bruno' },
  },
  {
    name: 'a commander that was deleted',
    cookie: '7',
    findById: () => undefined,
    expected: { status: 'unidentified', reason: 'deleted' },
  },
  {
    // The optional-chaining discriminator. `?.value` must hand the empty string to the parser
    // as `''`; collapsing it to `undefined` — an `|| undefined` or a `?? undefined` on that line
    // would — reports a saved-but-blank choice as one that was never made.
    name: 'a saved value that is blank',
    cookie: '',
    findById: () => commander(7, 'Bruno'),
    expected: { status: 'unidentified', reason: 'unreadable' },
  },
  {
    name: 'a store that refuses to answer',
    cookie: '7',
    findById: () => {
      throw new Error('SQLITE_BUSY')
    },
    expected: { status: 'unidentified', reason: 'lookup-failed' },
  },
]

describe('resolveCommander', () => {
  // The core logs a throwing lookup through console.error; that trace is the core's own
  // contract, so it is muted here rather than dumped once per case in this block.
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

  beforeEach(() => {
    mockCookies.mockReset()
    mockGetDatabase.mockReset().mockReturnValue(FAKE_DB)
    mockCreateSqliteUserRepository.mockReset()
  })

  afterAll(() => {
    consoleError.mockRestore()
  })

  describe('the cookie it reads', () => {
    it('looks the saved choice up under exactly the name the picker writes it to', async () => {
      const store = arrangeCookie('7')
      arrangeRepository(() => commander(7, 'Bruno'))

      await callResolveCommander()

      expect(store.get).toHaveBeenCalledTimes(1)
      expect(store.get).toHaveBeenCalledWith(COOKIE_NAME)
    })

    it('reports no-choice when the store holds no such cookie, without asking for a user', async () => {
      const store = arrangeCookie(undefined)
      const findById = arrangeRepository(() => commander(7, 'Bruno'))

      await expect(callResolveCommander()).resolves.toEqual({
        status: 'unidentified',
        reason: 'no-choice',
      })
      expect(store.get).toHaveBeenCalledTimes(1)
      expect(findById).not.toHaveBeenCalled()
    })
  })

  describe('the lookup it wires', () => {
    it('hands the id parsed out of the cookie to the repository as a number', async () => {
      arrangeCookie('007')
      const findById = arrangeRepository(() => commander(7, 'Bruno'))

      const verdict = await callResolveCommander()

      expect(findById).toHaveBeenCalledTimes(1)
      expect(findById).toHaveBeenCalledWith(7)
      expect(verdict).toEqual({ status: 'identified', userId: 7, name: 'Bruno' })
    })

    it('builds its repository from the database the config produces, fresh on every call', async () => {
      arrangeCookie('7')
      const findById = arrangeRepository(() => commander(7, 'Bruno'))

      await callResolveCommander()
      await callResolveCommander()

      expect(mockGetDatabase).toHaveBeenCalledTimes(2)
      expect(mockCreateSqliteUserRepository).toHaveBeenCalledTimes(2)
      expect(mockCreateSqliteUserRepository).toHaveBeenCalledWith(FAKE_DB)
      expect(findById).toHaveBeenCalledTimes(2)
    })
  })

  describe('the repository method is extracted, never bound', () => {
    // The root writes `createSqliteUserRepository(getDatabase()).findById`, so the method leaves
    // the object without its receiver; the core then calls it as `deps.findUserById(id)`, which
    // makes the receiver the deps bag — never the repository. user-repo-impl.ts:27 is safe only
    // because findById closes over `queryDb` and never touches `this`, and nothing in the types
    // says so. This is the case that fails the day someone refactors that method to use `this`.
    it('fails closed to lookup-failed the moment findById depends on its receiver', async () => {
      arrangeCookie('7')
      mockCreateSqliteUserRepository.mockReturnValue({
        table: 'users',
        findById(this: { table: string }): User {
          return commander(this.table.length, 'Bruno')
        },
      })

      await expect(callResolveCommander()).resolves.toEqual({
        status: 'unidentified',
        reason: 'lookup-failed',
      })
    })
  })

  describe('delegation', () => {
    // One arm per path out of the root. Each row would break on a second verdict path, a
    // rewritten reason, or a dep wired to the wrong thing — none of them on the core's logic,
    // which the block above already owns.
    it.each(VERDICTS)(
      'returns the verdict the core produced — $name',
      async ({ cookie, findById, expected }) => {
        arrangeCookie(cookie)
        arrangeRepository(findById)

        await expect(callResolveCommander()).resolves.toEqual(expected)
      },
    )
  })
})
