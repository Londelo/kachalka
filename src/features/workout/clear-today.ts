import type { ClearedDayRepository } from './cleared-day-repository'
import type { WorkoutRepository } from './workout-repository'
import { createClearedDayKey } from './cleared-day'

export type ClearTodayResult = {
  date: string
  deletedCount: number
}

/**
 * The one operation this feature exists for: a commander clears today, so every
 * set he logged for today across all his exercises is removed and the day is
 * marked cleared, keeping the same-weekday copy off it until he logs something
 * himself again.
 *
 * The rows are deleted rather than rewritten with an empty set array —
 * `logWorkoutUseCase` refuses an empty array, so a day stored as `[]` could
 * never be re-saved through the normal path, and War Logs and Force Progression
 * must read the day as genuinely empty rather than as a session of zero sets.
 *
 * The marker is written only after every delete returns. A delete that throws
 * partway leaves the day unmarked, so a retry starts from a clean slate instead
 * of from a day half-cleared but already marked cleared.
 *
 * An empty `logs` is the normal case, not an error — he clears a day the copy
 * filled but never edited, or he presses the button twice.
 */
export function clearTodayUseCase(
  clearedDayRepo: ClearedDayRepository,
  workoutRepo: WorkoutRepository,
) {
  return {
    execute(userId: number, date: string): ClearTodayResult {
      const key = createClearedDayKey(userId, date)

      const logs = workoutRepo.findByDate(key.userId, key.date)

      logs.forEach((log) => workoutRepo.delete(log.id))

      clearedDayRepo.mark(key.userId, key.date)

      return { date: key.date, deletedCount: logs.length }
    },
  }
}
