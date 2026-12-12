import type { ClearedDayRepository } from './cleared-day-repository'
import { createClearedDayKey } from './cleared-day'
import type { WorkoutRepository } from '@/features/workout/workout-repository'
import type { WorkoutLog, WorkoutSet } from '@/features/workout/types'
import {
  validateSet,
  collapseSets,
  createEmptyLog,
} from '@/features/workout/workout-entity'

// Logging a set is the only thing that ends a cleared day, so the marker for the exact (userId, date) he just logged against is removed after the save. The key is built and validated by the domain before the delete, and the clock is never read: a log written for a past date must not un-clear today, and vice versa. A marker that outlives a failed unmark is harmless — the same-weekday copy only fires when no session exists for that date — so losing the set he just completed is the worse failure and the unmark never propagates.
export function logWorkoutUseCase(
  repo: WorkoutRepository,
  clearedDayRepo?: ClearedDayRepository,
) {
  return {
    execute(userId: number, exerciseId: number, date: string, sets: WorkoutSet[]): WorkoutLog {
      if (sets.length === 0) {
        throw new Error('Must log at least one set')
      }

      sets.forEach((set, index) => validateSet(set, index + 1))

      const collapsed = collapseSets(sets)

      const existing = repo.findByDateAndExercise(userId, date, exerciseId)

      let saved: WorkoutLog
      if (existing) {
        const updated = repo.update(existing.id, collapsed)
        if (!updated) {
          throw new Error(
            'Workout log not found — it was removed before your set could be saved.',
          )
        }
        saved = updated
      } else {
        const unsaved = createEmptyLog(userId, exerciseId, date)
        saved = repo.create({ ...unsaved, sets: collapsed })
      }

      if (clearedDayRepo) {
        try {
          const key = createClearedDayKey(userId, date)
          clearedDayRepo.unmark(key.userId, key.date)
        } catch {
          // A stale marker is harmless; a lost set is not.
        }
      }

      return saved
    },
  }
}
