import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockDb = {}

const mockDateModule = vi.hoisted(() => ({
  getTodayLocalDate: vi.fn(),
}))

const mockWorkoutRepo = {
  findById: vi.fn(),
  create: vi.fn(),
  findByDateAndExercise: vi.fn(),
  findByDate: vi.fn(),
  findAllByUser: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  findByDayOfWeek: vi.fn(),
  findLatestForExercise: vi.fn(),
  findHistoryByDate: vi.fn(),
}

const mockRoutineRepo = {
  findById: vi.fn(),
  findByUserAndDay: vi.fn(),
  findByUserExerciseAndDay: vi.fn(),
  findAllByUser: vi.fn(),
  findAllByUserGroupedByDay: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  exists: vi.fn(),
  exerciseExists: vi.fn(),
}

const mockLogWorkout = {
  execute: vi.fn(),
}

const mockGetTodayExercises = {
  execute: vi.fn(),
}

const mockGetWorkoutHistory = {
  execute: vi.fn(),
}

const mockGetUserVolume = {
  execute: vi.fn(),
}

const mockDeleteWorkout = {
  execute: vi.fn(),
}

const mockLog = {
  id: { value: 1 },
  userId: 1,
  exerciseId: 5,
  date: '2025-01-01',
  sets: [{ id: 's1', reps: 5, weight: 100 }],
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const mockExercises = [
  { exerciseId: 5, exerciseName: 'Squat', lastLog: null },
]

vi.mock('@/config/db', () => ({
  getDatabase: vi.fn(() => mockDb),
}))

vi.mock('@/features/workout/workout-repo-impl', () => ({
  createSqliteWorkoutRepository: vi.fn(() => mockWorkoutRepo),
}))

vi.mock('@/features/routine/routine-repo-impl', () => ({
  createSqliteRoutineRepository: vi.fn(() => mockRoutineRepo),
}))

vi.mock('@/features/workout/log-workout', () => ({
  logWorkoutUseCase: vi.fn(() => mockLogWorkout),
}))

vi.mock('@/features/workout/get-today-exercises', () => ({
  getTodayExercisesUseCase: vi.fn(() => mockGetTodayExercises),
}))

vi.mock('@/features/workout/get-workout-history', () => ({
  getWorkoutHistoryUseCase: vi.fn(() => mockGetWorkoutHistory),
}))

vi.mock('@/features/workout/get-user-volume', () => ({
  getUserVolumeUseCase: vi.fn(() => mockGetUserVolume),
}))

vi.mock('@/features/workout/delete-workout', () => ({
  deleteWorkoutUseCase: vi.fn(() => mockDeleteWorkout),
}))

vi.mock('@/shared/utils/date', async importOriginal => {
  const actual = await importOriginal<typeof import('@/shared/utils/date')>()
  return {
    ...actual,
    getTodayISO: vi.fn(actual.getTodayISO),
    getTodayLocalDate: mockDateModule.getTodayLocalDate,
  }
})

beforeEach(() => {
  vi.clearAllMocks()
  mockDateModule.getTodayLocalDate.mockReturnValue('2025-01-01')
  mockLogWorkout.execute.mockReset()
  mockGetTodayExercises.execute.mockReset()
  mockGetWorkoutHistory.execute.mockReset()
  mockGetUserVolume.execute.mockReset()
  mockClearToday.execute.mockReset()
})

const executedCases: string[] = []
const executedByBlock = new Map<string, number>()

afterEach(() => {
  const { currentTestName } = expect.getState()
  if (typeof currentTestName !== 'string') return
  executedCases.push(currentTestName)
  const block = currentTestName.split(' > ')[0]
  executedByBlock.set(block, (executedByBlock.get(block) ?? 0) + 1)
})

describe('logWorkoutAction', () => {
  it('returns success on valid log', async () => {
    mockLogWorkout.execute.mockReturnValue(mockLog)

    const { logWorkoutAction } = await import('@/features/workout/workout-server-actions')
    const result = await logWorkoutAction(1, 5, '2025-01-01', [{ id: 's1', reps: 5, weight: 100 }])

    expect(result.success).toBe(true)
    expect(result.log).toEqual(mockLog)
    expect(result.error).toBeUndefined()
  })

  it('returns failure when sets are invalid', async () => {
    mockLogWorkout.execute.mockImplementation(() => {
      throw new Error('Must log at least one set')
    })

    const { logWorkoutAction } = await import('@/features/workout/workout-server-actions')
    const result = await logWorkoutAction(1, 5, '2025-01-01', [])

    expect(result.success).toBe(false)
    expect(result.error).toBe('Must log at least one set')
    expect(result.log).toBeUndefined()
  })

  it('returns failure when weight is invalid', async () => {
    mockLogWorkout.execute.mockImplementation(() => {
      throw new Error('Weight must be non-negative')
    })

    const { logWorkoutAction } = await import('@/features/workout/workout-server-actions')
    const result = await logWorkoutAction(1, 5, '2025-01-01', [{ id: 's1', reps: 5, weight: -10 }])

    expect(result.success).toBe(false)
    expect(result.error).toBe('Weight must be non-negative')
  })

  it('returns failure for database errors', async () => {
    mockLogWorkout.execute.mockImplementation(() => {
      throw new Error('Connection refused')
    })

    const { logWorkoutAction } = await import('@/features/workout/workout-server-actions')
    const result = await logWorkoutAction(1, 5, '2025-01-01', [{ id: 's1', reps: 5, weight: 100 }])

    expect(result.success).toBe(false)
    expect(result.error).toBe('Connection refused')
  })

  it('returns failure when error is non-string', async () => {
    mockLogWorkout.execute.mockImplementation(() => {
      throw 'string error'
    })

    const { logWorkoutAction } = await import('@/features/workout/workout-server-actions')
    const result = await logWorkoutAction(1, 5, '2025-01-01', [{ id: 's1', reps: 5, weight: 100 }])

    expect(result.success).toBe(false)
    expect(result.error).toBe('Unknown error')
  })
})

describe('getTodayExercisesAction', () => {
  it('returns exercises on success', async () => {
    mockGetTodayExercises.execute.mockReturnValue(mockExercises)

    const { getTodayExercisesAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayExercisesAction(1, 0)

    expect(result.success).toBe(true)
    expect(result.exercises).toEqual(mockExercises)
    expect(result.error).toBeUndefined()
  })

  it('returns empty array when no exercises', async () => {
    mockGetTodayExercises.execute.mockReturnValue([])

    const { getTodayExercisesAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayExercisesAction(1, 0)

    expect(result.success).toBe(true)
    expect(result.exercises).toEqual([])
  })

  it('returns failure when routine query fails', async () => {
    mockGetTodayExercises.execute.mockImplementation(() => {
      throw new Error('Database error')
    })

    const { getTodayExercisesAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayExercisesAction(1, 0)

    expect(result.success).toBe(false)
    expect(result.error).toBe('Database error')
    expect(result.exercises).toBeNull()
  })

  it('returns failure when error is non-string', async () => {
    mockGetTodayExercises.execute.mockImplementation(() => {
      throw 'string error'
    })

    const { getTodayExercisesAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayExercisesAction(1, 0)

    expect(result.success).toBe(false)
    expect(result.error).toBe('Unknown error')
  })
})

describe('getHistoryAction', () => {
  it('returns history on success', async () => {
    const mockHistory = [
      {
        date: '2025-01-08',
        logs: [
          {
            id: 2,
            exerciseId: 5,
            exerciseName: 'Squat',
            sets: [{ id: 's1', reps: 5, weight: 105 }],
            volume: 525,
          },
        ],
      },
    ]
    mockGetWorkoutHistory.execute.mockReturnValue(mockHistory)

    const { getHistoryAction } = await import('@/features/workout/workout-server-actions')
    const result = await getHistoryAction(1)

    expect(result.success).toBe(true)
    expect(result.history).toEqual(mockHistory)
    expect(result.error).toBeUndefined()
  })

  it('returns empty array when user has no history', async () => {
    mockGetWorkoutHistory.execute.mockReturnValue([])

    const { getHistoryAction } = await import('@/features/workout/workout-server-actions')
    const result = await getHistoryAction(1)

    expect(result.success).toBe(true)
    expect(result.history).toEqual([])
    expect(result.error).toBeUndefined()
  })

  it('returns error on failure', async () => {
    mockGetWorkoutHistory.execute.mockImplementation(() => {
      throw new Error('Database error')
    })

    const { getHistoryAction } = await import('@/features/workout/workout-server-actions')
    const result = await getHistoryAction(1)

    expect(result.success).toBe(false)
    expect(result.error).toBe('Database error')
    expect(result.history).toBeUndefined()
  })

  it('returns Unknown error for non-Error exceptions', async () => {
    mockGetWorkoutHistory.execute.mockImplementation(() => {
      throw 'string error'
    })

    const { getHistoryAction } = await import('@/features/workout/workout-server-actions')
    const result = await getHistoryAction(1)

    expect(result.success).toBe(false)
    expect(result.error).toBe('Unknown error')
  })
})

describe('getTodayWorkoutsAction', () => {
  it('returns workouts on success', async () => {
    mockWorkoutRepo.findByDate.mockReturnValue([
      {
        id: 1,
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [{ id: 's1', reps: 5, weight: 100 }, { id: 's2', reps: 3, weight: 135 }],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result.success).toBe(true)
    expect(result.workouts).toEqual({
      5: [
        { id: 's1', weight: 100, reps: 5, count: undefined },
        { id: 's2', weight: 135, reps: 3, count: undefined },
      ],
    })
    expect(result.error).toBeUndefined()
  })

  it('returns empty object when no workouts today', async () => {
    mockWorkoutRepo.findByDate.mockReturnValue([])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result.success).toBe(true)
    expect(result.workouts).toEqual({})
    expect(result.error).toBeUndefined()
  })

  it('returns error on failure', async () => {
    mockWorkoutRepo.findByDate.mockImplementation(() => {
      throw new Error('Database error')
    })

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result.success).toBe(false)
    expect(result.error).toBe('Database error')
    expect(result.workouts).toBeNull()
  })

  it('returns Unknown error for non-Error exceptions', async () => {
    mockWorkoutRepo.findByDate.mockImplementation(() => {
      throw 'string error'
    })

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result.success).toBe(false)
    expect(result.error).toBe('Unknown error')
  })
})

describe('getTodayWorkoutsAction — counted sets', () => {
  beforeEach(() => {
    mockWorkoutRepo.findByDate.mockReset()
    mockGetTodayExercises.execute.mockReset()
  })

  it('carries id and count of a counted line into the client shape', async () => {
    mockWorkoutRepo.findByDate.mockReturnValue([
      {
        id: 1,
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [{ id: 's1', reps: 5, weight: 135, count: 3 }],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result).toEqual({
      success: true,
      workouts: { 5: [{ id: 's1', weight: 135, reps: 5, count: 3 }] },
      logIds: { 5: 1 },
    })
  })

  it('leaves a legacy line count undefined rather than defaulting it to 1', async () => {
    mockWorkoutRepo.findByDate.mockReturnValue([
      {
        id: 1,
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [{ id: 's1', reps: 5, weight: 135 }],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)
    const line = result.workouts![5][0]

    expect(result.success).toBe(true)
    expect(line.id).toBe('s1')
    expect(line.weight).toBe(135)
    expect(line.reps).toBe(5)
    expect(line.count).toBeUndefined()
    expect(line.count).not.toBe(1)
  })

  it.each([
    { label: 'a counted line', count: 3, expected: 3 },
    { label: 'a fractional count', count: 2.7, expected: 2.7 },
    { label: 'a zero count', count: 0, expected: 0 },
  ])(
    'passes $label through verbatim, neither floored nor defaulted',
    async ({ count, expected }) => {
      mockWorkoutRepo.findByDate.mockReturnValue([
        {
          id: 1,
          userId: 1,
          exerciseId: 5,
          date: '2025-01-01',
          sets: [{ id: 's1', reps: 5, weight: 135, count }],
          createdAt: '2025-01-01T00:00:00.000Z',
          updatedAt: '2025-01-01T00:00:00.000Z',
        },
      ])

      const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
      const result = await getTodayWorkoutsAction(1)

      expect(result.success).toBe(true)
      expect(result.error).toBeUndefined()
      expect(result.workouts![5][0].count).toBe(expected)
      expect(result.workouts).toEqual({
        5: [{ id: 's1', weight: 135, reps: 5, count: expected }],
      })
    },
  )

  it('keys each log by its own exercise id with its own lines', async () => {
    mockWorkoutRepo.findByDate.mockReturnValue([
      {
        id: 1,
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [{ id: 's1', reps: 5, weight: 135, count: 3 }],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
      {
        id: 2,
        userId: 1,
        exerciseId: 9,
        date: '2025-01-01',
        sets: [
          { id: 's2', reps: 8, weight: 95 },
          { id: 's3', reps: 2, weight: 60, count: 1 },
        ],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result.success).toBe(true)
    expect(Object.keys(result.workouts!).sort()).toEqual(['5', '9'])
    expect(result.workouts![5]).toEqual([{ id: 's1', weight: 135, reps: 5, count: 3 }])
    expect(result.workouts![9]).toEqual([
      { id: 's2', weight: 95, reps: 8, count: undefined },
      { id: 's3', weight: 60, reps: 2, count: 1 },
    ])
  })

  // Log ids (11, 27) share no value with any exercise id (5, 9) or set id ('s1'..'s3'),
  // so a wrong key, a swapped pairing, or a set id written where the log id belongs all fail this pin.
  it('maps each exercise id to its own log id from the same read, while its rows carry set ids', async () => {
    mockWorkoutRepo.findByDate.mockReturnValue([
      {
        id: 11,
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [{ id: 's1', reps: 5, weight: 135, count: 3 }],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
      {
        id: 27,
        userId: 1,
        exerciseId: 9,
        date: '2025-01-01',
        sets: [
          { id: 's2', reps: 8, weight: 95, count: 2 },
          { id: 's3', reps: 1, weight: 60 },
        ],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result).toEqual({
      success: true,
      workouts: {
        5: [{ id: 's1', weight: 135, reps: 5, count: 3 }],
        9: [
          { id: 's2', weight: 95, reps: 8, count: 2 },
          { id: 's3', weight: 60, reps: 1, count: undefined },
        ],
      },
      logIds: { 5: 11, 9: 27 },
    })
    expect(mockWorkoutRepo.findByDate).toHaveBeenCalledTimes(1)
  })

  it('lets the later log win the key when two logs share one exercise id', async () => {
    mockWorkoutRepo.findByDate.mockReturnValue([
      {
        id: 1,
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [{ id: 'first', reps: 5, weight: 135, count: 1 }],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
      {
        id: 2,
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [{ id: 'second', reps: 3, weight: 145, count: 2 }],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result.success).toBe(true)
    expect(Object.keys(result.workouts!)).toEqual(['5'])
    expect(result.workouts![5]).toEqual([{ id: 'second', weight: 145, reps: 3, count: 2 }])
  })

  it('returns an empty object, not null and not undefined, when there are no logs today', async () => {
    mockWorkoutRepo.findByDate.mockReturnValue([])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result.success).toBe(true)
    expect(result.error).toBeUndefined()
    expect(result.workouts).toEqual({})
    expect(result.workouts).not.toBeNull()
    expect(result.workouts).toBeDefined()
  })

  it('returns the failure envelope with the message and null workouts on an Error', async () => {
    mockWorkoutRepo.findByDate.mockImplementation(() => {
      throw new Error('Database connection lost')
    })

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result).toEqual({
      success: false,
      workouts: null,
      error: 'Database connection lost',
    })
  })

  it('returns the failure envelope with Unknown error on a non-Error throw', async () => {
    mockWorkoutRepo.findByDate.mockImplementation(() => {
      throw 'boom'
    })

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result).toEqual({ success: false, workouts: null, error: 'Unknown error' })
  })

  it('asks the repository for today as a YYYY-MM-DD string', async () => {
    mockWorkoutRepo.findByDate.mockReturnValue([])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    await getTodayWorkoutsAction(1)

    expect(mockWorkoutRepo.findByDate).toHaveBeenCalledTimes(1)
    expect(mockWorkoutRepo.findByDate).toHaveBeenCalledWith(
      1,
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    )
  })

  it('emits exactly the four wire keys and leaks nothing from the stored log', async () => {
    mockWorkoutRepo.findByDate.mockReturnValue([
      {
        id: 1,
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [{ id: 's1', reps: 5, weight: 135, count: 3, volume: 405, notes: 'x' }],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(Object.keys(result.workouts![5][0]).sort()).toEqual(['count', 'id', 'reps', 'weight'])
  })

  it('emits the identical line shape on both Today wires for the same fixture', async () => {
    const storedLine = { id: 's1', reps: 5, weight: 135, count: 3 }
    mockWorkoutRepo.findByDate.mockReturnValue([
      {
        id: 1,
        userId: 1,
        exerciseId: 5,
        date: '2025-01-01',
        sets: [storedLine],
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ])
    mockGetTodayExercises.execute.mockReturnValue([
      { exerciseId: 5, exerciseName: 'Squat', lastLog: [storedLine] },
    ])

    const { getTodayWorkoutsAction, getTodayExercisesAction } = await import(
      '@/features/workout/workout-server-actions'
    )
    const workoutsResult = await getTodayWorkoutsAction(1)
    const exercisesResult = await getTodayExercisesAction(1, 0)

    const workoutsLine = workoutsResult.workouts![5][0]
    const exercisesLine = exercisesResult.exercises![0].lastLog![0]

    expect(workoutsLine).toEqual(exercisesLine)
    expect(workoutsLine).toEqual({ id: 's1', weight: 135, reps: 5, count: 3 })
    expect(exercisesLine).toEqual({ id: 's1', weight: 135, reps: 5, count: 3 })
    expect(Object.keys(workoutsLine).sort()).toEqual(Object.keys(exercisesLine).sort())
  })
})

const SURVIVING_BLOCKS = [
  { block: 'logWorkoutAction', atLeast: 5 },
  { block: 'getTodayExercisesAction', atLeast: 4 },
  { block: 'getHistoryAction', atLeast: 4 },
  { block: 'getTodayWorkoutsAction', atLeast: 4 },
  { block: 'getTodayWorkoutsAction — counted sets', atLeast: 13 },
]

describe('the removed workout update write path', () => {
  it('exports exactly the seven surviving actions', async () => {
    const actions = await import('@/features/workout/workout-server-actions')

    expect(Object.keys(actions).sort()).toEqual([
      'clearTodayAction',
      'copyTodaySessionsAction',
      'deleteWorkoutAction',
      'getHistoryAction',
      'getTodayExercisesAction',
      'getTodayWorkoutsAction',
      'logWorkoutAction',
    ])
  })

  it('refuses to resolve the removed specifier while its surviving sibling still resolves', async () => {
    const removed = ['@/features/workout', 'update-workout'].join('/')
    const surviving = ['@/features/workout', 'workout-entity'].join('/')

    await expect(import(removed)).rejects.toThrow()
    await expect(import(surviving)).resolves.toHaveProperty('validateSet')
  })

  it('collects and runs every surviving describe block and no removed one', () => {
    for (const { block, atLeast } of SURVIVING_BLOCKS) {
      const ran = executedByBlock.get(block) ?? 0
      expect(ran, `describe block under-ran: ${block}`).toBeGreaterThanOrEqual(atLeast)
    }
    expect(executedByBlock.has('updateWorkoutAction')).toBe(false)
    expect(executedCases.filter((name) => name.startsWith('updateWorkoutAction'))).toEqual([])
  })
})

describe('getTodayWorkoutsAction — which calendar day it asks for', () => {
  const LOCAL_SENTINEL = '2026-11-25'
  const OTHER_LOCAL_SENTINEL = '2027-03-07'
  const FROZEN_UTC_INSTANT = '2026-11-27T23:30:00.000Z'

  afterEach(() => {
    vi.useRealTimers()
  })

  it('asks the repository for exactly the day getTodayLocalDate returned', async () => {
    mockDateModule.getTodayLocalDate.mockReturnValue(LOCAL_SENTINEL)
    mockWorkoutRepo.findByDate.mockReturnValue([])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    const result = await getTodayWorkoutsAction(1)

    expect(result.success).toBe(true)
    expect(mockWorkoutRepo.findByDate).toHaveBeenCalledTimes(1)
    expect(mockWorkoutRepo.findByDate).toHaveBeenCalledWith(1, LOCAL_SENTINEL)
  })

  it('never asks the repository for the UTC calendar day', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(FROZEN_UTC_INSTANT))
    const utcToday = new Date().toISOString().split('T')[0]
    mockDateModule.getTodayLocalDate.mockReturnValue(LOCAL_SENTINEL)
    mockWorkoutRepo.findByDate.mockReturnValue([])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    await getTodayWorkoutsAction(1)

    expect(utcToday).not.toBe(LOCAL_SENTINEL)
    expect(mockWorkoutRepo.findByDate).toHaveBeenCalledWith(1, LOCAL_SENTINEL)
    expect(mockWorkoutRepo.findByDate).not.toHaveBeenCalledWith(1, utcToday)
  })

  it('forwards a different sentinel verbatim rather than recomputing a date', async () => {
    mockDateModule.getTodayLocalDate.mockReturnValue(OTHER_LOCAL_SENTINEL)
    mockWorkoutRepo.findByDate.mockReturnValue([])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    await getTodayWorkoutsAction(1)

    expect(mockWorkoutRepo.findByDate).toHaveBeenCalledWith(1, OTHER_LOCAL_SENTINEL)
  })

  it('never reads the UTC helper getTodayISO', async () => {
    mockDateModule.getTodayLocalDate.mockReturnValue(LOCAL_SENTINEL)
    mockWorkoutRepo.findByDate.mockReturnValue([])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    await getTodayWorkoutsAction(1)
    const dateModule = await import('@/shared/utils/date')

    expect(dateModule.getTodayISO).not.toHaveBeenCalled()
  })

  it('reads the local clock exactly once per invocation', async () => {
    mockDateModule.getTodayLocalDate.mockReturnValue(LOCAL_SENTINEL)
    mockWorkoutRepo.findByDate.mockReturnValue([])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    await getTodayWorkoutsAction(1)

    expect(mockDateModule.getTodayLocalDate).toHaveBeenCalledTimes(1)
  })

  it('forwards the user id untouched as the first argument', async () => {
    mockDateModule.getTodayLocalDate.mockReturnValue(LOCAL_SENTINEL)
    mockWorkoutRepo.findByDate.mockReturnValue([])

    const { getTodayWorkoutsAction } = await import('@/features/workout/workout-server-actions')
    await getTodayWorkoutsAction(42)

    expect(mockWorkoutRepo.findByDate).toHaveBeenCalledWith(42, LOCAL_SENTINEL)
  })
})

// deleteWorkoutAction is the branch's only untested write path, and a destructive one: it is the
// code that removes a user's workout_logs row. What is pinned here is the action's own
// encapsulation — the (userId, logId) -> execute(logId, userId) argument reversal across two
// same-typed numbers, the success/failure envelope the Today page reads, and that the delete
// reaches the database only through the ownership-checked use case. The ownership rule itself and
// the two messages it rejects with are pinned by tests/unit/features/workout/delete-workout.spec.ts
// and are deliberately not re-asserted here.
describe('deleteWorkoutAction', () => {
  // Distinct on purpose: userId and logId are both `number`, so equal sentinels would let a
  // swapped or duplicated call pass. 7 and 203 collide with nothing in this file.
  const CALLER_ID = 7
  const LOG_ID = 203

  beforeEach(() => {
    mockDeleteWorkout.execute.mockReset()
    mockWorkoutRepo.findById.mockReset()
    mockWorkoutRepo.delete.mockReset()
  })

  it('returns exactly { success: true } and no error key when the delete is accepted', async () => {
    const { deleteWorkoutAction } = await import('@/features/workout/workout-server-actions')

    const result = await deleteWorkoutAction(CALLER_ID, LOG_ID)

    expect(result).toStrictEqual({ success: true })
    expect(mockDeleteWorkout.execute).toHaveBeenCalledTimes(1)
  })

  it('hands the use case (logId, userId) — reversed against the action signature, in that order', async () => {
    const { deleteWorkoutAction } = await import('@/features/workout/workout-server-actions')

    await deleteWorkoutAction(CALLER_ID, LOG_ID)

    expect(mockDeleteWorkout.execute).toHaveBeenCalledWith(LOG_ID, CALLER_ID)
  })

  it('builds the use case on the workout repository made from the database singleton', async () => {
    const { deleteWorkoutAction } = await import('@/features/workout/workout-server-actions')

    await deleteWorkoutAction(CALLER_ID, LOG_ID)

    const { createSqliteWorkoutRepository } = await import('@/features/workout/workout-repo-impl')
    const { deleteWorkoutUseCase } = await import('@/features/workout/delete-workout')

    expect(createSqliteWorkoutRepository).toHaveBeenCalledWith(mockDb)
    expect(deleteWorkoutUseCase).toHaveBeenCalledWith(mockWorkoutRepo)
  })

  it('never touches the row through the repository itself — the delete goes only via the use case', async () => {
    const { deleteWorkoutAction } = await import('@/features/workout/workout-server-actions')

    await deleteWorkoutAction(CALLER_ID, LOG_ID)

    expect(mockWorkoutRepo.delete).not.toHaveBeenCalled()
    expect(mockWorkoutRepo.findById).not.toHaveBeenCalled()
  })

  // The two messages are the ones deleteWorkoutUseCase actually throws; pinning them verbatim is
  // what proves the page receives a refusal as a message rather than as a silent success.
  it.each([
    { name: 'a log that does not exist', message: 'Workout log not found' },
    { name: 'a log owned by another user', message: 'Only the owner can delete this workout log' },
  ])(
    'reports $name as a failed envelope carrying the use case message verbatim',
    async ({ message }) => {
      mockDeleteWorkout.execute.mockImplementation(() => {
        throw new Error(message)
      })

      const { deleteWorkoutAction } = await import('@/features/workout/workout-server-actions')
      const result = await deleteWorkoutAction(CALLER_ID, LOG_ID)

      expect(result).toStrictEqual({ success: false, error: message })
    },
  )

  it.each([
    { name: 'a string', thrown: 'string error' },
    { name: 'undefined', thrown: undefined },
  ])(
    'reports a throw of $name as Unknown error rather than reading a property off it',
    async ({ thrown }) => {
      mockDeleteWorkout.execute.mockImplementation(() => {
        throw thrown
      })

      const { deleteWorkoutAction } = await import('@/features/workout/workout-server-actions')
      const result = await deleteWorkoutAction(CALLER_ID, LOG_ID)

      expect(result).toStrictEqual({ success: false, error: 'Unknown error' })
    },
  )
})

const mockExerciseRepo = vi.hoisted(() => ({
  findById: vi.fn(),
  findByName: vi.fn(),
  findAll: vi.fn(),
  create: vi.fn(),
  updateName: vi.fn(),
  delete: vi.fn(),
  findByOwner: vi.fn(),
  inAnyRoutine: vi.fn(),
}))

const mockCopySameWeekdaySessions = vi.hoisted(() => ({
  execute: vi.fn(),
}))

vi.mock('@/features/exercise/exercise-repo-impl', () => ({
  createSqliteExerciseRepository: vi.fn(() => mockExerciseRepo),
}))

vi.mock('@/features/workout/copy-same-weekday-sessions', () => ({
  copySameWeekdaySessionsUseCase: vi.fn(() => mockCopySameWeekdaySessions),
}))

// copyTodaySessionsAction is the imperative shell of the same-weekday copy: it opens the database,
// wires the four repositories and the id generator into the use case, hands execute the caller's id
// plus one server-side Date, and translates the outcome into this file's { success, … } union. What
// it decides — which session is copied, which lines survive validateSet, how counts fold, whether a
// cleared day is re-filled — is pinned by
// tests/unit/features/workout/copy-same-weekday-sessions.spec.ts and is stubbed away here on
// purpose, so the two specs never assert the same thing. Pinned here is only the shell's own
// encapsulation: that all four repositories are built from the one handle, the full five-argument
// injection order, the one-clock argument, and the error translation that must never let a rejection
// reach the browser. The fifth argument is pinned here and nowhere else: the use case declares
// clearedDayRepo as OPTIONAL, so a shell that stops handing it over still type-checks, and the guard
// it feeds silently degrades to "never cleared". copy-same-weekday-sessions.spec.ts builds the use
// case by hand and always supplies the repository, so only this shell spec can catch the omission.
describe('copyTodaySessionsAction', () => {
  const CALLER_USER_ID = 41

  const oneCopied = { exerciseId: 5, exerciseName: 'Squat', setCount: 3 }
  const nothingCopied = { copied: [], skippedAlreadyLogged: [], skippedNoSource: [] }

  beforeEach(() => {
    mockCopySameWeekdaySessions.execute.mockReset()
    mockCopySameWeekdaySessions.execute.mockReturnValue(nothingCopied)
  })

  async function loadAction() {
    const mod = await import('@/features/workout/workout-server-actions')
    const useCaseModule = await import('@/features/workout/copy-same-weekday-sessions')
    const repoModule = await import('@/features/exercise/exercise-repo-impl')
    const clearedDayRepoModule = await import('@/features/workout/cleared-day-repo-impl')
    const idModule = await import('@/shared/utils/id')
    return {
      action: mod.copyTodaySessionsAction,
      useCaseFactory: vi.mocked(useCaseModule.copySameWeekdaySessionsUseCase),
      exerciseRepoFactory: vi.mocked(repoModule.createSqliteExerciseRepository),
      clearedDayRepoFactory: vi.mocked(clearedDayRepoModule.createSqliteClearedDayRepository),
      generateId: idModule.generateId,
    }
  }

  it('returns { success: true, copied } and nothing else when the copy copies a session', async () => {
    mockCopySameWeekdaySessions.execute.mockReturnValue({
      copied: [oneCopied],
      skippedAlreadyLogged: [9],
      skippedNoSource: [11],
    })

    const { action } = await loadAction()
    const result = await action(CALLER_USER_ID)

    expect(result).toStrictEqual({ success: true, copied: [oneCopied] })
  })

  it('reports a copy that copied nothing as a success, not an error', async () => {
    const { action } = await loadAction()
    const result = await action(CALLER_USER_ID)

    expect(result.success).toBe(true)
    expect(result).toStrictEqual({ success: true, copied: [] })
    expect('error' in result).toBe(false)
  })

  // Four, not three: the cleared-day repository the copy's guard reads is built by this shell too,
  // and a case that counted only three would let a shell that never builds it — or builds it and
  // drops it on the floor — pass. Every one of the four must come from the ONE handle: a second
  // getDatabase() would be a second connection, and the cleared-day read would not share the
  // transaction scope of the writes it gates.
  it('builds all four repositories from the one database singleton, each exactly once', async () => {
    const { action, exerciseRepoFactory, clearedDayRepoFactory } = await loadAction()

    await action(CALLER_USER_ID)

    const workoutModule = await import('@/features/workout/workout-repo-impl')
    const routineModule = await import('@/features/routine/routine-repo-impl')
    const workoutRepoFactory = vi.mocked(workoutModule.createSqliteWorkoutRepository)
    const routineRepoFactory = vi.mocked(routineModule.createSqliteRoutineRepository)

    expect(workoutRepoFactory).toHaveBeenCalledTimes(1)
    expect(routineRepoFactory).toHaveBeenCalledTimes(1)
    expect(exerciseRepoFactory).toHaveBeenCalledTimes(1)
    expect(clearedDayRepoFactory).toHaveBeenCalledTimes(1)
    expect(workoutRepoFactory).toHaveBeenCalledWith(mockDb)
    expect(routineRepoFactory).toHaveBeenCalledWith(mockDb)
    expect(exerciseRepoFactory).toHaveBeenCalledWith(mockDb)
    expect(clearedDayRepoFactory).toHaveBeenCalledWith(mockDb)

    // Identity across all four, not just each against the fixture: `toHaveBeenCalledWith(mockDb)`
    // compares four times against one shared object, so it is the pairwise `.toBe` that says the
    // handle the cleared-day factory got IS the handle the workout factory got.
    const workoutHandle = workoutRepoFactory.mock.calls[0][0]
    expect(routineRepoFactory.mock.calls[0][0]).toBe(workoutHandle)
    expect(exerciseRepoFactory.mock.calls[0][0]).toBe(workoutHandle)
    expect(clearedDayRepoFactory.mock.calls[0][0]).toBe(workoutHandle)
  })

  // The whole tuple, not its first three. Routine, workout and exercise are three structurally
  // different repository objects, so a swap among them is caught by name — but the arguments past
  // `third` are the ones that were never read, and an absent fifth was indistinguishable from a
  // correct one. Pinning all five is what makes a dropped or swapped tail red here rather than only
  // in a browser run.
  it('injects the five arguments into the use case in the order (routine, workout, exercise, generateId, clearedDayRepo)', async () => {
    const { action, useCaseFactory, generateId } = await loadAction()

    await action(CALLER_USER_ID)

    expect(useCaseFactory).toHaveBeenCalledTimes(1)
    const [first, second, third, fourth, fifth] = useCaseFactory.mock.calls[0]
    expect(first).toBe(mockRoutineRepo)
    expect(second).toBe(mockWorkoutRepo)
    expect(third).toBe(mockExerciseRepo)
    expect(fourth).toBe(generateId)
    expect(fifth).toBe(mockClearedDayRepo)
  })

  // The arity claim, now five. Because the use case's fifth parameter is declared optional, arity is
  // the ONLY thing that can notice the shell stopped passing it: nothing else in the type system or
  // in this file would have. The fifth argument must also be the very object
  // createSqliteClearedDayRepository returned — tying it to the factory's own output rather than to
  // the fixture alone is what rejects a stand-in, and it is the assertion that turns red the moment
  // the fifth argument is deleted from the shell.
  it('injects exactly five arguments — generateId itself fourth, minting lowercase hex, and the cleared-day repository the factory built fifth', async () => {
    const { action, useCaseFactory, generateId, clearedDayRepoFactory } = await loadAction()

    await action(CALLER_USER_ID)

    const args = useCaseFactory.mock.calls[0]
    expect(args).toHaveLength(5)

    const injected = args[3]
    expect(injected).toBe(generateId)

    const minted = injected!()
    expect(typeof minted).toBe('string')
    expect(minted).toMatch(/^[0-9a-f]+$/)

    const builtClearedDayRepo = clearedDayRepoFactory.mock.results[0]?.value
    expect(builtClearedDayRepo).toBe(mockClearedDayRepo)
    expect(args[4]).toBe(builtClearedDayRepo)
  })

  it('calls execute exactly once with (userId, a Date) and nothing more', async () => {
    const { action } = await loadAction()

    await action(CALLER_USER_ID)

    expect(mockCopySameWeekdaySessions.execute).toHaveBeenCalledTimes(1)
    const args = mockCopySameWeekdaySessions.execute.mock.calls[0]
    expect(args).toHaveLength(2)
    expect(args[0]).toBe(CALLER_USER_ID)
    expect(args[1]).toBeInstanceOf(Date)
  })

  it('hands execute the server clock, not a date string or a weekday number', async () => {
    const { action } = await loadAction()

    await action(CALLER_USER_ID)

    const clock = mockCopySameWeekdaySessions.execute.mock.calls[0][1]
    expect(typeof clock).not.toBe('string')
    expect(typeof clock).not.toBe('number')
    expect(Math.abs(Number(clock) - Date.now())).toBeLessThanOrEqual(5000)
  })

  it('constructs at most one Date for the whole call', async () => {
    const { action } = await loadAction()

    const RealDate = Date
    let constructions = 0
    class CountingDate extends RealDate {
      constructor(...args: ConstructorParameters<typeof RealDate>) {
        super(...args)
        constructions += 1
      }
    }
    vi.stubGlobal('Date', CountingDate)

    let pending: Promise<unknown>
    try {
      pending = action(CALLER_USER_ID)
    } finally {
      vi.unstubAllGlobals()
    }
    const result = await pending

    expect(constructions).toBeLessThanOrEqual(1)
    expect(result).toStrictEqual({ success: true, copied: [] })
  })

  it('never asks the date helper for a formatted day — the shell does no date arithmetic', async () => {
    const { action } = await loadAction()

    await action(CALLER_USER_ID)

    expect(mockDateModule.getTodayLocalDate).not.toHaveBeenCalled()
  })

  it('never re-reads today: neither today-read use case is reached from the copy', async () => {
    const { action } = await loadAction()

    await action(CALLER_USER_ID)

    expect(mockGetTodayExercises.execute).not.toHaveBeenCalled()
    expect(mockWorkoutRepo.findByDate).not.toHaveBeenCalled()
  })

  it('carries Error.message verbatim on the failure arm, with copied present and empty', async () => {
    mockCopySameWeekdaySessions.execute.mockImplementation(() => {
      throw new Error('SQLITE_BUSY')
    })

    const { action } = await loadAction()

    await expect(action(CALLER_USER_ID)).resolves.toStrictEqual({
      success: false,
      error: 'SQLITE_BUSY',
      copied: [],
    })
  })

  it.each([
    { name: 'a string', thrown: 'boom' },
    { name: 'a plain object', thrown: { code: 5 } },
    { name: 'undefined', thrown: undefined },
    { name: 'null', thrown: null },
    { name: 'the number zero', thrown: 0 },
  ])(
    'answers $name thrown by the use case with Unknown error, never a rejection',
    async ({ thrown }) => {
      mockCopySameWeekdaySessions.execute.mockImplementation(() => {
        throw thrown
      })

      const { action } = await loadAction()

      await expect(action(CALLER_USER_ID)).resolves.toStrictEqual({
        success: false,
        error: 'Unknown error',
        copied: [],
      })
    },
  )

  it('catches a database that will not open before the use case is ever built', async () => {
    const { action, useCaseFactory, exerciseRepoFactory } = await loadAction()
    const { getDatabase } = await import('@/config/db')
    vi.mocked(getDatabase).mockImplementationOnce(() => {
      throw new Error('no such file')
    })

    await expect(action(CALLER_USER_ID)).resolves.toStrictEqual({
      success: false,
      error: 'no such file',
      copied: [],
    })

    expect(useCaseFactory).not.toHaveBeenCalled()
    expect(exerciseRepoFactory).not.toHaveBeenCalled()
  })

  it.each([
    {
      name: 'success',
      prepare: () =>
        mockCopySameWeekdaySessions.execute.mockReturnValue({
          copied: [oneCopied],
          skippedAlreadyLogged: [],
          skippedNoSource: [],
        }),
    },
    {
      name: 'failure',
      prepare: () =>
        mockCopySameWeekdaySessions.execute.mockImplementation(() => {
          throw new Error('SQLITE_BUSY')
        }),
    },
  ])('always hands the caller a copied array, even on the $name arm', async ({ prepare }) => {
    prepare()

    const { action } = await loadAction()
    const result = await action(CALLER_USER_ID)

    expect(Array.isArray(result.copied)).toBe(true)
  })
})


const mockClearedDayRepo = vi.hoisted(() => ({
  find: vi.fn(),
  mark: vi.fn(),
  unmark: vi.fn(),
}))

const mockClearToday = vi.hoisted(() => ({
  execute: vi.fn(),
}))

vi.mock('@/features/workout/cleared-day-repo-impl', () => ({
  createSqliteClearedDayRepository: vi.fn(() => mockClearedDayRepo),
}))

vi.mock('@/features/workout/clear-today', () => ({
  clearTodayUseCase: vi.fn(() => mockClearToday),
}))

// clearTodayAction is the imperative shell of the clear-today operation: it opens the database,
// builds the cleared-day and workout repositories from that one handle, injects them into the use
// case in (clearedDay, workout) order, hands execute the caller's own (userId, date), and
// translates the outcome into this file's { success, … } union. What it decides — that the rows are
// deleted before the marker is written, that an empty day is not an error, which rows qualify at
// all — is pinned by tests/unit/features/workout/clear-today.spec.ts, and the SQL beneath it by
// tests/unit/features/workout/cleared-day-repo-impl.spec.ts. Both are stubbed to nothing here on
// purpose, so neither behaviour is re-asserted. Pinned here is only the shell's own encapsulation:
// the two-repository build, the argument order across two same-typed repository arguments, the
// date forwarded verbatim rather than recomputed, and the error translation that must never let a
// rejection reach the browser.
describe('clearTodayAction', () => {
  // Distinct from every other id and date in this file: userId 3 and 2026-12-05 collide with
  // nothing, so a stale call from another case cannot satisfy an assertion here.
  const CALLER_ID = 3
  const CLEARED_DATE = '2026-12-05'

  async function loadAction() {
    const mod = await import('@/features/workout/workout-server-actions')
    const useCaseModule = await import('@/features/workout/clear-today')
    const clearedRepoModule = await import('@/features/workout/cleared-day-repo-impl')
    const workoutRepoModule = await import('@/features/workout/workout-repo-impl')
    return {
      action: mod.clearTodayAction,
      useCaseFactory: vi.mocked(useCaseModule.clearTodayUseCase),
      clearedRepoFactory: vi.mocked(clearedRepoModule.createSqliteClearedDayRepository),
      workoutRepoFactory: vi.mocked(workoutRepoModule.createSqliteWorkoutRepository),
    }
  }

  beforeEach(() => {
    mockClearToday.execute.mockReset()
    mockClearToday.execute.mockReturnValue({ date: CLEARED_DATE, deletedCount: 3 })
  })

  // Scenario 1 — the success arm, and specifically that `error` is ABSENT rather than undefined:
  // the page branches on the envelope's shape, and a present-but-undefined key is a different shape.
  it('returns exactly { success: true, deletedCount } with no error key when rows were deleted', async () => {
    const { action } = await loadAction()

    const result = await action(CALLER_ID, CLEARED_DATE)

    expect(result).toStrictEqual({ success: true, deletedCount: 3 })
    expect('error' in result).toBe(false)
  })

  // Scenario 2 — the shell opens the database itself, through the same singleton every sibling uses.
  it('opens the database through the singleton exactly once', async () => {
    const { action } = await loadAction()
    const { getDatabase } = await import('@/config/db')

    await action(CALLER_ID, CLEARED_DATE)

    expect(getDatabase).toHaveBeenCalledTimes(1)
  })

  // Scenario 3 — both repositories come from the ONE handle. Two separate getDatabase() calls would
  // be a second connection and the deletes and the marker write would not share a transaction scope.
  it('builds both repositories exactly once, each from the same database handle', async () => {
    const { action, clearedRepoFactory, workoutRepoFactory } = await loadAction()

    await action(CALLER_ID, CLEARED_DATE)

    expect(clearedRepoFactory).toHaveBeenCalledTimes(1)
    expect(workoutRepoFactory).toHaveBeenCalledTimes(1)
    expect(clearedRepoFactory).toHaveBeenCalledWith(mockDb)
    expect(workoutRepoFactory).toHaveBeenCalledWith(mockDb)
    expect(clearedRepoFactory.mock.calls[0][0]).toBe(workoutRepoFactory.mock.calls[0][0])
  })

  // Scenario 4 — the argument order across two same-typed repository arguments. Both parameters are
  // a repository object, so a swap type-checks and only fails at runtime, in the wrong table.
  it('injects the cleared-day repository first and the workout repository second', async () => {
    const { action, useCaseFactory } = await loadAction()

    await action(CALLER_ID, CLEARED_DATE)

    expect(useCaseFactory).toHaveBeenCalledTimes(1)
    const [first, second] = useCaseFactory.mock.calls[0]
    expect(first).toBe(mockClearedDayRepo)
    expect(second).toBe(mockWorkoutRepo)
  })

  // Scenario 5 — the two arguments the page resolved arrive untouched, and nothing extra is appended.
  it('calls execute with exactly (userId, date) in that order and nothing more', async () => {
    const { action } = await loadAction()

    await action(CALLER_ID, CLEARED_DATE)

    expect(mockClearToday.execute).toHaveBeenCalledTimes(1)
    const args = mockClearToday.execute.mock.calls[0]
    expect(args).toHaveLength(2)
    expect(args[0]).toBe(CALLER_ID)
    expect(args[1]).toBe(CLEARED_DATE)
  })

  // Scenario 6 — a different pair, so a hard-coded (3, '2026-12-05') anywhere in the action fails.
  it('forwards a different userId and date verbatim rather than a constant', async () => {
    const { action } = await loadAction()

    await action(7, '2026-01-31')

    expect(mockClearToday.execute).toHaveBeenCalledWith(7, '2026-01-31')
  })

  // Scenario 7 — the case that catches a `new Date().toISOString()` reappearing in the action. The
  // clock is frozen at an instant whose UTC calendar day is 2026-11-27, which is neither the date
  // passed nor any date the action could invent; the guard assertion proves the sentinel really
  // differs from the frozen instant, so the case can never pass vacuously.
  it('forwards the passed date under a clock whose UTC day differs, never a recomputed one', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-27T23:30:00.000Z'))
    const utcToday = new Date().toISOString().split('T')[0]

    try {
      const { action } = await loadAction()
      await action(CALLER_ID, CLEARED_DATE)
    } finally {
      vi.useRealTimers()
    }

    expect(utcToday).toBe('2026-11-27')
    expect(utcToday).not.toBe(CLEARED_DATE)
    expect(mockClearToday.execute).toHaveBeenCalledTimes(1)
    expect(mockClearToday.execute).toHaveBeenCalledWith(CALLER_ID, CLEARED_DATE)
    expect(mockClearToday.execute).not.toHaveBeenCalledWith(CALLER_ID, utcToday)
  })

  // The shell does no date arithmetic of any kind: not the UTC helper, not the local one.
  it('never asks the date helpers for a day — the page owns naming the day', async () => {
    const { action } = await loadAction()

    await action(CALLER_ID, CLEARED_DATE)

    expect(mockDateModule.getTodayLocalDate).not.toHaveBeenCalled()
    const dateModule = await import('@/shared/utils/date')
    expect(dateModule.getTodayISO).not.toHaveBeenCalled()
  })

  // Scenarios 8 and 9 — one branch, both real rejection messages the use case below actually throws.
  // The deletedCount key must be ABSENT on this arm, not undefined: the page reads its absence.
  it.each([
    { name: 'a rejected date', message: 'date must be a valid YYYY-MM-DD calendar date' },
    { name: 'a locked database', message: 'SQLITE_BUSY: database is locked' },
  ])(
    'reports $name as a failed envelope carrying the message verbatim, with no deletedCount key',
    async ({ message }) => {
      mockClearToday.execute.mockImplementation(() => {
        throw new Error(message)
      })

      const { action } = await loadAction()
      const result = await action(CALLER_ID, CLEARED_DATE)

      expect(result).toStrictEqual({ success: false, error: message })
      expect('deletedCount' in result).toBe(false)
    },
  )

  // Scenario 10 — anything that is not an Error yields 'Unknown error'. The object entry is the one
  // with teeth: a { message } shape must NOT be read for its message, and String(e) would leak
  // '[object Object]' where this must answer the fixed phrase.
  it.each([
    { name: 'a string', thrown: 'string error' },
    { name: 'undefined', thrown: undefined },
    { name: 'null', thrown: null },
    { name: 'the number zero', thrown: 0 },
    { name: 'an object carrying a message', thrown: { message: 'not an Error' } },
  ])(
    'answers a throw of $name with Unknown error, never a rejection and never a read property',
    async ({ thrown }) => {
      mockClearToday.execute.mockImplementation(() => {
        throw thrown
      })

      const { action } = await loadAction()
      const result = await action(CALLER_ID, CLEARED_DATE)

      expect(result).toStrictEqual({ success: false, error: 'Unknown error' })
      expect('deletedCount' in result).toBe(false)
    },
  )

  // Scenario 11 — an Error whose message is the empty string. Recorded as the action actually
  // behaves: the message is passed through, so the caller receives '' and not the fallback.
  it('passes an empty Error message through as the empty string rather than the fallback', async () => {
    mockClearToday.execute.mockImplementation(() => {
      throw new Error('')
    })

    const { action } = await loadAction()
    const result = await action(CALLER_ID, CLEARED_DATE)

    expect(result).toStrictEqual({ success: false, error: '' })
    expect(result.error).not.toBe('Unknown error')
    expect('deletedCount' in result).toBe(false)
  })

  // Scenario 12 — the catch covers the whole body. A database that will not open must be reported
  // as a failed envelope, and the use case must never be constructed for it.
  it('catches a database that will not open before either repository is built', async () => {
    const { action, useCaseFactory, clearedRepoFactory } = await loadAction()
    const { getDatabase } = await import('@/config/db')
    vi.mocked(getDatabase).mockImplementationOnce(() => {
      throw new Error('no such file')
    })

    await expect(action(CALLER_ID, CLEARED_DATE)).resolves.toStrictEqual({
      success: false,
      error: 'no such file',
    })

    expect(useCaseFactory).not.toHaveBeenCalled()
    expect(clearedRepoFactory).not.toHaveBeenCalled()
  })

  // Scenario 13 — a server action crosses a serialisation boundary; nothing in the envelope may be
  // a class instance, a Date, or a function.
  it('returns an envelope that survives JSON serialisation unchanged', async () => {
    const { action } = await loadAction()

    const result = await action(CALLER_ID, CLEARED_DATE)

    expect(JSON.parse(JSON.stringify(result))).toStrictEqual(result)
  })
})

// The second half of ticket 2.18: logWorkoutUseCase gained an optional cleared-day repository so
// that logging a set ends the marker, and this is the one live call site that supplies it. Only the
// wiring is pinned — that the second argument is now the cleared-day repository, and that adding it
// disturbed neither the return shape nor the failure path. The removal itself is pinned by
// tests/unit/features/workout/log-workout.spec.ts and is not re-asserted here.
describe('logWorkoutAction — the cleared-day repository wiring', () => {
  beforeEach(() => {
    mockLogWorkout.execute.mockReset()
  })

  // Scenario 14 — the argument the marker-removal behaviour depends on existing at all. Without it
  // the behaviour lives in the domain and never fires in the running app.
  it('passes the cleared-day repository as logWorkoutUseCase second argument', async () => {
    mockLogWorkout.execute.mockReturnValue(mockLog)

    const { logWorkoutAction } = await import('@/features/workout/workout-server-actions')
    const logModule = await import('@/features/workout/log-workout')
    await logWorkoutAction(1, 5, '2026-12-05', [{ id: 's1', reps: 5, weight: 100 }])

    const useCaseFactory = vi.mocked(logModule.logWorkoutUseCase)
    expect(useCaseFactory).toHaveBeenCalledTimes(1)
    const args = useCaseFactory.mock.calls[0]
    expect(args).toHaveLength(2)
    expect(args[0]).toBe(mockWorkoutRepo)
    expect(args[1]).toBe(mockClearedDayRepo)
  })

  it('builds that cleared-day repository from the same database handle as the workout repository', async () => {
    mockLogWorkout.execute.mockReturnValue(mockLog)

    const { logWorkoutAction } = await import('@/features/workout/workout-server-actions')
    const clearedRepoModule = await import('@/features/workout/cleared-day-repo-impl')
    const workoutRepoModule = await import('@/features/workout/workout-repo-impl')
    await logWorkoutAction(1, 5, '2026-12-05', [{ id: 's1', reps: 5, weight: 100 }])

    const clearedRepoFactory = vi.mocked(clearedRepoModule.createSqliteClearedDayRepository)
    const workoutRepoFactory = vi.mocked(workoutRepoModule.createSqliteWorkoutRepository)
    expect(clearedRepoFactory).toHaveBeenCalledTimes(1)
    expect(clearedRepoFactory).toHaveBeenCalledWith(mockDb)
    expect(clearedRepoFactory.mock.calls[0][0]).toBe(workoutRepoFactory.mock.calls[0][0])
  })

  // Scenario 15 — the new wiring did not disturb the success shape.
  it('still returns { success: true, log } with no error key', async () => {
    mockLogWorkout.execute.mockReturnValue(mockLog)

    const { logWorkoutAction } = await import('@/features/workout/workout-server-actions')
    const result = await logWorkoutAction(1, 5, '2026-12-05', [
      { id: 's1', reps: 5, weight: 100 },
    ])

    expect(result.success).toBe(true)
    expect(result.log).toEqual(mockLog)
    expect(result.error).toBeUndefined()
  })

  // Scenario 16 — and neither did it disturb the failure path.
  it('still returns the failure envelope when the use case rejects', async () => {
    mockLogWorkout.execute.mockImplementation(() => {
      throw new Error('Must log at least one set')
    })

    const { logWorkoutAction } = await import('@/features/workout/workout-server-actions')
    const result = await logWorkoutAction(1, 5, '2026-12-05', [])

    expect(result).toStrictEqual({ success: false, error: 'Must log at least one set' })
    expect('log' in result).toBe(false)
  })
})
