import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getTodayExercisesUseCase } from '@/features/workout/get-today-exercises'
import type { WorkoutRepository } from '@/features/workout/workout-repository'
import type { RoutineRepository } from '@/features/routine/routine-repository'
import type { ExerciseRepository } from '@/features/exercise/exercise-repository'

function makeWorkoutRepo(overrides?: Partial<WorkoutRepository>) {
  return {
    findById: vi.fn(),
    create: vi.fn(),
    findByDateAndExercise: vi.fn(),
    findByDate: vi.fn(),
    findAllByUser: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    findByDayOfWeek: vi.fn(),
    findLatestForExercise: vi.fn(),
    ...overrides,
  } as unknown as any
}

function makeRoutineRepo(overrides?: Partial<RoutineRepository>) {
  return {
    findById: vi.fn(),
    findByUserAndDay: vi.fn(),
    findByUserExerciseAndDay: vi.fn(),
    findAllByUser: vi.fn(),
    findAllByUserGroupedByDay: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
    exists: vi.fn(),
    exerciseExists: vi.fn(),
    ...overrides,
  } as unknown as any
}

function makeExerciseRepo(overrides?: Partial<ExerciseRepository>) {
  return {
    findById: vi.fn(),
    findByName: vi.fn(),
    findAll: vi.fn(),
    create: vi.fn(),
    updateName: vi.fn(),
    delete: vi.fn(),
    findByOwner: vi.fn(),
    inAnyRoutine: vi.fn(),
    ...overrides,
  } as unknown as any
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('getTodayExercisesUseCase', () => {
  it('returns exercises for today day-of-week', () => {
    const routineRepo = makeRoutineRepo()
    const workoutRepo = makeWorkoutRepo()
    const exerciseRepo = makeExerciseRepo()

    routineRepo.findAllByUser.mockReturnValue([
      { id: { value: 1 }, userId: 1, exerciseId: 5, dayOfWeek: 'Monday' },
      { id: { value: 2 }, userId: 1, exerciseId: 10, dayOfWeek: 'Wednesday' },
    ])

    exerciseRepo.findById.mockReturnValue({ id: { value: 5 }, name: 'Bench Press' })

    const useCase = getTodayExercisesUseCase(routineRepo, workoutRepo, exerciseRepo)
    const result = useCase.execute(1, 0) // Monday = 0

    expect(result).toHaveLength(1)
    expect(result[0].exerciseId).toBe(5)
    expect(result[0].exerciseName).toBe('Bench Press')
  })

  it('returns empty array when no exercises assigned', () => {
    const routineRepo = makeRoutineRepo()
    const workoutRepo = makeWorkoutRepo()
    const exerciseRepo = makeExerciseRepo()

    routineRepo.findAllByUser.mockReturnValue([])

    const useCase = getTodayExercisesUseCase(routineRepo, workoutRepo, exerciseRepo)
    const result = useCase.execute(1, 0)

    expect(result).toEqual([])
  })

  it('never queries the most recent session for an exercise', () => {
    const routineRepo = makeRoutineRepo()
    const workoutRepo = makeWorkoutRepo()
    const exerciseRepo = makeExerciseRepo()

    routineRepo.findAllByUser.mockReturnValue([
      { id: { value: 1 }, userId: 1, exerciseId: 5, dayOfWeek: 'Monday' },
    ])

    exerciseRepo.findById.mockReturnValue({ id: { value: 5 }, name: 'Bench Press' })

    const useCase = getTodayExercisesUseCase(routineRepo, workoutRepo, exerciseRepo)
    const result = useCase.execute(1, 0)

    expect(result).toEqual([{ exerciseId: 5, exerciseName: 'Bench Press' }])
    expect(workoutRepo.findLatestForExercise).not.toHaveBeenCalled()
  })

  it('excludes exercises with no routine assignment', () => {
    const routineRepo = makeRoutineRepo()
    const workoutRepo = makeWorkoutRepo()
    const exerciseRepo = makeExerciseRepo()

    routineRepo.findAllByUser.mockReturnValue([
      { id: { value: 1 }, userId: 1, exerciseId: 5, dayOfWeek: 'Wednesday' },
    ])

    const useCase = getTodayExercisesUseCase(routineRepo, workoutRepo, exerciseRepo)
    const result = useCase.execute(1, 0) // Monday

    expect(result).toHaveLength(0)
  })

  it('filters by the correct day of week', () => {
    const routineRepo = makeRoutineRepo()
    const workoutRepo = makeWorkoutRepo()
    const exerciseRepo = makeExerciseRepo()

    routineRepo.findAllByUser.mockReturnValue([
      { id: { value: 1 }, userId: 1, exerciseId: 5, dayOfWeek: 'Monday' },
      { id: { value: 2 }, userId: 1, exerciseId: 10, dayOfWeek: 'Monday' },
      { id: { value: 3 }, userId: 1, exerciseId: 15, dayOfWeek: 'Wednesday' },
    ])

    exerciseRepo.findById.mockReturnValueOnce({ id: { value: 5 }, name: 'Bench Press' })
      .mockReturnValueOnce({ id: { value: 10 }, name: 'Squat' })

    const useCase = getTodayExercisesUseCase(routineRepo, workoutRepo, exerciseRepo)
    const result = useCase.execute(1, 0) // Monday

    expect(result).toHaveLength(2)
    expect(result.map(r => r.exerciseId)).toContain(5)
    expect(result.map(r => r.exerciseId)).toContain(10)
  })
})

const MONDAY = 0
const WEDNESDAY = 2

describe('getTodayExercisesUseCase — no lastLog', () => {
it('falls back to UNKNOWN when the exercise is gone', () => {
  const routineRepo = makeRoutineRepo()
  const workoutRepo = makeWorkoutRepo()
  const exerciseRepo = makeExerciseRepo()

  routineRepo.findAllByUser.mockReturnValue([
    { id: { value: 1 }, userId: 1, exerciseId: 5, dayOfWeek: 'Monday' },
  ])
  exerciseRepo.findById.mockReturnValue(undefined)

  const result = getTodayExercisesUseCase(routineRepo, workoutRepo, exerciseRepo).execute(1, MONDAY)

  expect(result).toEqual([{ exerciseId: 5, exerciseName: 'UNKNOWN' }])
  expect(workoutRepo.findLatestForExercise).not.toHaveBeenCalled()
})

it('filters by day and returns only the two identity keys on every line', () => {
  const routineRepo = makeRoutineRepo()
  const workoutRepo = makeWorkoutRepo()
  const exerciseRepo = makeExerciseRepo()

  routineRepo.findAllByUser.mockReturnValue([
    { id: { value: 1 }, userId: 1, exerciseId: 5, dayOfWeek: 'Monday' },
    { id: { value: 2 }, userId: 1, exerciseId: 10, dayOfWeek: 'Wednesday' },
  ])
  exerciseRepo.findById.mockImplementation((id: number) =>
    id === 5 ? { id: { value: 5 }, name: 'Bench Press' } : { id: { value: 10 }, name: 'Squat' },
  )

  const useCase = getTodayExercisesUseCase(routineRepo, workoutRepo, exerciseRepo)

  expect(useCase.execute(1, MONDAY)).toEqual([{ exerciseId: 5, exerciseName: 'Bench Press' }])
  expect(useCase.execute(1, WEDNESDAY)).toEqual([{ exerciseId: 10, exerciseName: 'Squat' }])
  expect(workoutRepo.findLatestForExercise).not.toHaveBeenCalled()
})
})
