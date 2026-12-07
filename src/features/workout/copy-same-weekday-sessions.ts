import type { ClearedDayRepository } from './cleared-day-repository'
import { checkTodayClearedUseCase, type TodayClearedVerdict } from './is-today-cleared'
import type { RoutineRepository } from '@/features/routine/routine-repository'
import type { WorkoutRepository } from '@/features/workout/workout-repository'
import type { ExerciseRepository } from '@/features/exercise/exercise-repository'
import type { DayOfWeek, RoutineAssignment } from '@/features/routine/routine-entity'
import { numberToDayOfWeek } from '@/features/routine/routine-entity'
import { getTodayLocalDate, jsDayToAppIndex } from '@/shared/utils/date'
import {
  validateSet,
  collapseSetFigures,
  calculateSetCount,
  type CollapsibleSet,
  type CollapsedSet,
} from '@/features/workout/workout-entity'
import type { WorkoutLog, WorkoutSet } from '@/features/workout/types'

export type CopiedSession = {
  exerciseId: number
  exerciseName: string
  setCount: number
}

export type CopySameWeekdaySessionsResult = {
  copied: CopiedSession[]
  skippedAlreadyLogged: number[]
  skippedNoSource: number[]
}

function emptyCopyResult(): CopySameWeekdaySessionsResult {
  return { copied: [], skippedAlreadyLogged: [], skippedNoSource: [] }
}

// Only an un-cleared day may be filled. 'lookup-failed' injects nothing alongside 'cleared': a store that will not answer must never be allowed to re-fill a day the commander deliberately cleared, and that is why the verdict has three members instead of a boolean.
function mayInjectSessions(verdict: TodayClearedVerdict): boolean {
  switch (verdict.status) {
    case 'not-cleared':
      return true
    case 'cleared':
    case 'lookup-failed':
      return false
  }
}

function selectSurvivingLines(storedSets: WorkoutSet[]): CollapsibleSet[] {
  const lines: CollapsibleSet[] = []

  for (const line of storedSets) {
    try {
      validateSet(line)
      lines.push({ weight: line.weight, reps: line.reps, count: line.count })
    } catch {
      // validateSet is the write path's only judge; a line it refuses is dropped.
    }
  }

  return lines
}

// A cleared day is never re-filled: the marker is read once per arrival, under the exact local date these rows are written with, and anything but 'not-cleared' returns the nothing-to-copy result before a single session is looked up or created. The check is never caught — an unexpected throw aborts before the loop rather than defaulting to injecting.
export function copySameWeekdaySessionsUseCase(
  routineRepo: RoutineRepository,
  workoutRepo: WorkoutRepository,
  exerciseRepo: ExerciseRepository,
  createSetId: () => string,
  clearedDayRepo?: ClearedDayRepository,
) {
  return {
    execute(userId: number, now: Date): CopySameWeekdaySessionsResult {
      // One clock, read twice: the date is local and the weekday is local, so a
      // UTC helper here would let the two disagree across local midnight.
      const today = getTodayLocalDate(now)
      const weekday = jsDayToAppIndex(now.getDay())
      const todayDay: DayOfWeek = numberToDayOfWeek(weekday)

      if (clearedDayRepo) {
        const verdict = checkTodayClearedUseCase(clearedDayRepo).execute(userId, today)

        if (!mayInjectSessions(verdict)) {
          return emptyCopyResult()
        }
      }

      const copied: CopiedSession[] = []
      const skippedAlreadyLogged: number[] = []
      const skippedNoSource: number[] = []

      const assignments = routineRepo
        .findAllByUser(userId)
        .filter((assignment: RoutineAssignment) => assignment.dayOfWeek === todayDay)

      for (const assignment of assignments) {
        const { exerciseId } = assignment

        if (workoutRepo.findByDateAndExercise(userId, today, exerciseId)) {
          skippedAlreadyLogged.push(exerciseId)
          continue
        }

        const source = workoutRepo.findMostRecentSameWeekdayBefore(
          userId,
          exerciseId,
          today,
          weekday,
        )

        if (!source) {
          skippedNoSource.push(exerciseId)
          continue
        }

        const folded = collapseSetFigures(
          selectSurvivingLines(Array.isArray(source.sets) ? source.sets : []),
        )

        if (folded.length === 0) {
          skippedNoSource.push(exerciseId)
          continue
        }

        const sets: WorkoutSet[] = folded.map((figure: CollapsedSet) => ({
          id: createSetId(),
          weight: figure.weight,
          reps: figure.reps,
          count: figure.count,
        }))

        const newLog: Omit<WorkoutLog, 'id' | 'createdAt' | 'updatedAt'> = {
          userId,
          exerciseId,
          date: today,
          sets,
        }
        workoutRepo.create(newLog)

        const exercise = exerciseRepo.findById(exerciseId)

        copied.push({
          exerciseId,
          exerciseName: exercise?.name ?? 'UNKNOWN',
          setCount: calculateSetCount(sets),
        })
      }

      return { copied, skippedAlreadyLogged, skippedNoSource }
    },
  }
}
