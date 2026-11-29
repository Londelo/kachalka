import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getDatabase } from '@/config/db'
import { createSqliteUserRepository } from '@/features/user/user-repo-impl'
import { getCurrentCommanderUseCase } from '@/features/user/get-current-commander'

type UnitMock = ReturnType<typeof vi.fn>

const mockDb = {}

const mockRepo = {
  findById: vi.fn(),
  findByName: vi.fn(),
  findAll: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
}

const mockCreateUser = {
  execute: vi.fn(),
}

const mockGetUsers = {
  execute: vi.fn(),
}

const mockUser = {
  id: { value: 1 },
  name: 'Alice',
}

const mockParseUserIdCookieValue = vi.fn()

const mockGetCurrentCommander = {
  execute: vi.fn(),
}

const mockGetDatabase = vi.mocked(getDatabase)
const mockCreateSqliteUserRepository = vi.mocked(createSqliteUserRepository)
const mockGetCurrentCommanderUseCase = vi.mocked(getCurrentCommanderUseCase)

vi.mock('@/config/db', () => ({
  getDatabase: vi.fn(() => mockDb),
}))

vi.mock('@/features/user/user-repo-impl', () => ({
  createSqliteUserRepository: vi.fn(() => mockRepo),
}))

vi.mock('@/features/user/create-user', () => ({
  createUserUseCase: vi.fn(() => mockCreateUser),
}))

vi.mock('@/features/user/get-users', () => ({
  getUsersUseCase: vi.fn(() => mockGetUsers),
}))

vi.mock('@/features/user/parse-user-id-cookie', () => ({
  parseUserIdCookieValue: mockParseUserIdCookieValue,
}))

vi.mock('@/features/user/get-current-commander', () => ({
  getCurrentCommanderUseCase: vi.fn(() => mockGetCurrentCommander),
}))

beforeEach(() => {
  vi.clearAllMocks()
  mockCreateUser.execute.mockReset()
  mockGetUsers.execute.mockReset()
  mockParseUserIdCookieValue.mockReset()
  mockGetCurrentCommander.execute.mockReset()
  mockGetDatabase.mockReset().mockReturnValue(mockDb as never)
  mockCreateSqliteUserRepository.mockReset().mockReturnValue(mockRepo as never)
})

describe('createUserAction', () => {
  it('returns success with user on valid name', async () => {
    mockCreateUser.execute.mockReturnValue(mockUser)

    const { createUserAction } = await import('@/features/user/user-server-actions')
    const result = await createUserAction('Alice')

    expect(result.success).toBe(true)
    expect(result.user).toEqual(mockUser)
    expect(result.error).toBeUndefined()
  })

  it('passes name to use case', async () => {
    mockCreateUser.execute.mockReturnValue(mockUser)

    const { createUserAction } = await import('@/features/user/user-server-actions')
    await createUserAction('Alice')

    expect(mockCreateUser.execute).toHaveBeenCalledWith('Alice')
  })

  it('returns failure when user already exists', async () => {
    mockCreateUser.execute.mockImplementation(() => {
      throw new Error('User already exists')
    })

    const { createUserAction } = await import('@/features/user/user-server-actions')
    const result = await createUserAction('Alice')

    expect(result.success).toBe(false)
    expect(result.error).toBe('User already exists')
    expect(result.user).toBeUndefined()
  })

  it('returns failure for empty name', async () => {
    const { createUserAction } = await import('@/features/user/user-server-actions')
    const result = await createUserAction('')

    expect(result.success).toBe(false)
    expect(result.error).toBe('Name is required')
  })

  it('returns failure for whitespace-only name', async () => {
    const { createUserAction } = await import('@/features/user/user-server-actions')
    const result = await createUserAction('   ')

    expect(result.success).toBe(false)
    expect(result.error).toBe('Name is required')
  })

  it('returns internal error message on use case failure', async () => {
    mockCreateUser.execute.mockImplementation(() => {
      throw new Error('Database connection lost')
    })

    const { createUserAction } = await import('@/features/user/user-server-actions')
    const result = await createUserAction('Alice')

    expect(result.success).toBe(false)
    expect(result.error).toBe('Database connection lost')
  })

  it('returns failure for non-string name input', async () => {
    const { createUserAction } = await import('@/features/user/user-server-actions')
    const result = await createUserAction(null as unknown as string)

    expect(result.success).toBe(false)
    expect(result.error).toBe('Name is required')
  })
})

describe('getUsersAction', () => {
  it('returns user list on success', async () => {
    mockGetUsers.execute.mockReturnValue([mockUser])

    const { getUsersAction } = await import('@/features/user/user-server-actions')
    const result = await getUsersAction()

    expect(result).toEqual([mockUser])
  })

  it('returns empty array when no users exist', async () => {
    mockGetUsers.execute.mockReturnValue([])

    const { getUsersAction } = await import('@/features/user/user-server-actions')
    const result = await getUsersAction()

    expect(result).toEqual([])
  })

  it('returns multiple users', async () => {
    const users = [
      { id: { value: 1 }, name: 'Alice' },
      { id: { value: 2 }, name: 'Bob' },
    ]
    mockGetUsers.execute.mockReturnValue(users)

    const { getUsersAction } = await import('@/features/user/user-server-actions')
    const result = await getUsersAction()

    expect(result).toHaveLength(2)
    expect(result[0].name).toBe('Alice')
    expect(result[1].name).toBe('Bob')
  })
})

describe('getCurrentCommanderAction', () => {
  const NO_SELECTION = { status: 'unidentified', reason: 'no-selection' }
  const BRUNO = { status: 'identified', userId: 1, name: 'Bruno' }

  type FailureCase = {
    label: string
    inject: () => void
    notCalled: Array<{ name: string; mock: UnitMock }>
  }

  const FAILURE_CASES: FailureCase[] = [
    {
      label: 'getDatabase throws',
      inject: () =>
        mockGetDatabase.mockImplementationOnce(() => {
          throw new Error('db down')
        }),
      notCalled: [
        { name: 'createSqliteUserRepository', mock: mockCreateSqliteUserRepository },
        { name: 'getCurrentCommanderUseCase', mock: mockGetCurrentCommanderUseCase },
        { name: 'parseUserIdCookieValue', mock: mockParseUserIdCookieValue },
        { name: 'execute', mock: mockGetCurrentCommander.execute },
      ],
    },
    {
      label: 'createSqliteUserRepository throws',
      inject: () =>
        mockCreateSqliteUserRepository.mockImplementationOnce(() => {
          throw new Error('repo boom')
        }),
      notCalled: [
        { name: 'parseUserIdCookieValue', mock: mockParseUserIdCookieValue },
        { name: 'execute', mock: mockGetCurrentCommander.execute },
      ],
    },
    {
      label: 'parseUserIdCookieValue throws',
      inject: () =>
        mockParseUserIdCookieValue.mockImplementationOnce(() => {
          throw new Error('parse boom')
        }),
      notCalled: [{ name: 'execute', mock: mockGetCurrentCommander.execute }],
    },
    {
      label: 'execute throws an Error',
      inject: () =>
        mockGetCurrentCommander.execute.mockImplementationOnce(() => {
          throw new Error('locked')
        }),
      notCalled: [],
    },
    {
      label: 'execute throws a string',
      inject: () =>
        mockGetCurrentCommander.execute.mockImplementationOnce(() => {
          throw 'locked'
        }),
      notCalled: [],
    },
    {
      label: 'execute throws null',
      inject: () =>
        mockGetCurrentCommander.execute.mockImplementationOnce(() => {
          throw null
        }),
      notCalled: [],
    },
    {
      label: 'execute throws a plain object',
      inject: () =>
        mockGetCurrentCommander.execute.mockImplementationOnce(() => {
          throw { boom: true }
        }),
      notCalled: [],
    },
  ]

  it('resolves to the exact identified value the use case returned', async () => {
    mockParseUserIdCookieValue.mockReturnValue(1)
    mockGetCurrentCommander.execute.mockReturnValue(BRUNO)

    const { getCurrentCommanderAction } = await import('@/features/user/user-server-actions')
    const result = await getCurrentCommanderAction('1')

    expect(result).toBe(BRUNO)
    expect(result).toEqual({ status: 'identified', userId: 1, name: 'Bruno' })
  })

  it('resolves to the exact unidentified value the use case returned', async () => {
    const notFound = { status: 'unidentified', reason: 'not-found' }
    mockParseUserIdCookieValue.mockReturnValue(9)
    mockGetCurrentCommander.execute.mockReturnValue(notFound)

    const { getCurrentCommanderAction } = await import('@/features/user/user-server-actions')
    const result = await getCurrentCommanderAction('9')

    expect(result).toBe(notFound)
    expect(result).toEqual({ status: 'unidentified', reason: 'not-found' })
  })

  it('returns a pending promise rather than a bare value', async () => {
    mockParseUserIdCookieValue.mockReturnValue(1)
    mockGetCurrentCommander.execute.mockReturnValue(BRUNO)

    const { getCurrentCommanderAction } = await import('@/features/user/user-server-actions')
    const pending = getCurrentCommanderAction('1')

    expect(pending).toBeInstanceOf(Promise)
    await pending
  })

  it('builds the pipeline from the database once each, with the right arguments', async () => {
    mockParseUserIdCookieValue.mockReturnValue(1)
    mockGetCurrentCommander.execute.mockReturnValue(BRUNO)

    const { getCurrentCommanderAction } = await import('@/features/user/user-server-actions')
    await getCurrentCommanderAction('1')

    expect(mockGetDatabase).toHaveBeenCalledTimes(1)
    expect(mockGetDatabase).toHaveBeenCalledWith()
    expect(mockCreateSqliteUserRepository).toHaveBeenCalledTimes(1)
    expect(mockCreateSqliteUserRepository).toHaveBeenCalledWith(mockDb)
    expect(mockGetCurrentCommanderUseCase).toHaveBeenCalledTimes(1)
    expect(mockGetCurrentCommanderUseCase).toHaveBeenCalledWith(mockRepo)
  })

  it('calls the collaborators in db, repo, use case, parser, execute order', async () => {
    mockParseUserIdCookieValue.mockReturnValue(1)
    mockGetCurrentCommander.execute.mockReturnValue(BRUNO)

    const { getCurrentCommanderAction } = await import('@/features/user/user-server-actions')
    await getCurrentCommanderAction('1')

    const order = [
      mockGetDatabase.mock.invocationCallOrder[0],
      mockCreateSqliteUserRepository.mock.invocationCallOrder[0],
      mockGetCurrentCommanderUseCase.mock.invocationCallOrder[0],
      mockParseUserIdCookieValue.mock.invocationCallOrder[0],
      mockGetCurrentCommander.execute.mock.invocationCallOrder[0],
    ]

    expect(order.every((n) => typeof n === 'number')).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it.each(['1', ' 7 ', 'not-a-number'])(
    'forwards the raw cookie value %j to the parser untouched',
    async (raw) => {
      mockParseUserIdCookieValue.mockReturnValue(1)
      mockGetCurrentCommander.execute.mockReturnValue(BRUNO)

      const { getCurrentCommanderAction } = await import('@/features/user/user-server-actions')
      await getCurrentCommanderAction(raw)

      expect(mockParseUserIdCookieValue).toHaveBeenCalledTimes(1)
      expect(mockParseUserIdCookieValue).toHaveBeenCalledWith(raw)
    },
  )

  it('forwards undefined to the parser without substituting an empty string', async () => {
    mockParseUserIdCookieValue.mockReturnValue(null)
    mockGetCurrentCommander.execute.mockReturnValue(NO_SELECTION)

    const { getCurrentCommanderAction } = await import('@/features/user/user-server-actions')
    await getCurrentCommanderAction(undefined)

    expect(mockParseUserIdCookieValue).toHaveBeenCalledTimes(1)
    expect(mockParseUserIdCookieValue.mock.calls).toEqual([[undefined]])
  })

  it.each([1, null])(
    'forwards the parsed value %p to execute exactly once',
    async (parsed) => {
      mockParseUserIdCookieValue.mockReturnValue(parsed)
      mockGetCurrentCommander.execute.mockReturnValue(NO_SELECTION)

      const { getCurrentCommanderAction } = await import('@/features/user/user-server-actions')
      await getCurrentCommanderAction('1')

      expect(mockGetCurrentCommander.execute).toHaveBeenCalledTimes(1)
      expect(mockGetCurrentCommander.execute).toHaveBeenCalledWith(parsed)
    },
  )

  it.each(FAILURE_CASES)(
    'resolves to unidentified no-selection when $label',
    async ({ inject, notCalled }) => {
      inject()

      const { getCurrentCommanderAction } = await import('@/features/user/user-server-actions')
      const pending = getCurrentCommanderAction('1')

      expect(pending).toBeInstanceOf(Promise)
      await expect(pending).resolves.toEqual(NO_SELECTION)

      const result = await pending
      expect(result).not.toHaveProperty('name')
      expect(Object.isFrozen(result)).toBe(true)

      for (const collaborator of notCalled) {
        expect(collaborator.mock).not.toHaveBeenCalled()
      }
    },
  )

  it('re-reads the database and re-parses on every call instead of caching', async () => {
    mockParseUserIdCookieValue.mockReturnValue(1)
    mockGetCurrentCommander.execute.mockReturnValue(BRUNO)

    const { getCurrentCommanderAction } = await import('@/features/user/user-server-actions')
    await getCurrentCommanderAction('1')
    await getCurrentCommanderAction('2')

    expect(mockGetDatabase).toHaveBeenCalledTimes(2)
    expect(mockCreateSqliteUserRepository).toHaveBeenCalledTimes(2)
    expect(mockParseUserIdCookieValue.mock.calls).toEqual([['1'], ['2']])
    expect(mockGetCurrentCommander.execute).toHaveBeenCalledTimes(2)
  })
})
