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

export function copySameWeekdaySessionsUseCase(
  routineRepo: RoutineRepository,
  workoutRepo: WorkoutRepository,
  exerciseRepo: ExerciseRepository,
  createSetId: () => string,
) {
  return {
    execute(userId: number, now: Date): CopySameWeekdaySessionsResult {
      // One clock, read twice: the date is local and the weekday is local, so a
      // UTC helper here would let the two disagree across local midnight.
      const today = getTodayLocalDate(now)
      const weekday = jsDayToAppIndex(now.getDay())
      const todayDay: DayOfWeek = numberToDayOfWeek(weekday)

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
