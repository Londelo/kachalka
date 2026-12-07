import type { WorkoutRepository } from '@/features/workout/workout-repository'
import { createEmptyLog } from '@/features/workout/workout-entity'

export type CopyPreviousSessionResult =
  | { readonly copied: true; readonly sourceDate: string; readonly lines: number }
  | { readonly copied: false; readonly reason: 'no-previous-session' | 'already-logged' }

export function copyPreviousSessionUseCase(
  workoutRepo: WorkoutRepository,
  generateId: () => string,
) {
  return {
    async execute(
      userId: number,
      exerciseId: number,
      todayDate: string,
    ): Promise<CopyPreviousSessionResult> {
      const previous = workoutRepo.findLatestForExercise(userId, exerciseId)

      if (!previous || previous.date >= todayDate || previous.sets.length === 0) {
        return { copied: false, reason: 'no-previous-session' }
      }

      if (workoutRepo.findByDateAndExercise(userId, todayDate, exerciseId)) {
        return { copied: false, reason: 'already-logged' }
      }

      const sets = previous.sets.map((line) => ({
        id: generateId(),
        weight: line.weight,
        reps: line.reps,
        ...(line.count === undefined ? {} : { count: line.count }),
      }))

      workoutRepo.create({ ...createEmptyLog(userId, exerciseId, todayDate), sets })

      return { copied: true, sourceDate: previous.date, lines: sets.length }
    },
  }
}
