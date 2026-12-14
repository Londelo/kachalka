import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { eq, sql, desc } from 'drizzle-orm'
import * as schema from '@/db/schema'
import type { WorkoutRepository } from '@/features/workout/workout-repository'
import type { WorkoutLog, WorkoutSet } from '@/features/workout/types'
import { and } from 'drizzle-orm'
import * as R from 'ramda'
import { calculateVolume, decodeStoredSets } from '@/features/workout/workout-entity'

function mapRowToWorkoutLog(row: Record<string, unknown>): WorkoutLog {
  const parsedSets = decodeStoredSets(row.sets)

  return {
    id: Number(row.id),
    userId: Number(row.userId),
    exerciseId: Number(row.exerciseId),
    date: row.date as string,
    sets: parsedSets,
    createdAt: row.created_at instanceof Date ? (row.created_at as Date).toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? (row.updated_at as Date).toISOString() : String(row.updated_at),
  }
}

export function createSqliteWorkoutRepository(db: ReturnType<typeof Database>): WorkoutRepository {
  const queryDb = drizzle(db, { schema })

  return {
    findById(id: number): WorkoutLog | undefined {
      const row = queryDb
        .select()
        .from(schema.workoutLogs)
        .where(eq(schema.workoutLogs.id, id))
        .limit(1)
        .get()

      if (!row) return undefined
      return mapRowToWorkoutLog(row)
    },

    create(log: Omit<WorkoutLog, 'id' | 'createdAt' | 'updatedAt'>): WorkoutLog {
      const inserted = queryDb
        .insert(schema.workoutLogs)
        .values({
          userId: log.userId,
          exerciseId: log.exerciseId,
          date: log.date,
          sets: JSON.stringify(log.sets),
        })
        .returning({
          id: schema.workoutLogs.id,
          userId: schema.workoutLogs.userId,
          exerciseId: schema.workoutLogs.exerciseId,
          date: schema.workoutLogs.date,
          sets: schema.workoutLogs.sets,
          createdAt: schema.workoutLogs.createdAt,
          updatedAt: schema.workoutLogs.updatedAt,
        })
        .get()

      return mapRowToWorkoutLog(inserted)
    },

    findByDateAndExercise(userId: number, date: string, exerciseId: number): WorkoutLog | undefined {
      const row = queryDb
        .select()
        .from(schema.workoutLogs)
        .where(and(
          eq(schema.workoutLogs.userId, userId),
          eq(schema.workoutLogs.date, date),
          eq(schema.workoutLogs.exerciseId, exerciseId),
        ))
        .limit(1)
        .get()

      if (!row) return undefined
      return mapRowToWorkoutLog(row)
    },

    findByDate(userId: number, date: string): WorkoutLog[] {
      const rows = queryDb
        .select()
        .from(schema.workoutLogs)
        .where(and(
          eq(schema.workoutLogs.userId, userId),
          eq(schema.workoutLogs.date, date),
        ))
        .all()

      return R.map(mapRowToWorkoutLog, rows)
    },

    findAllByUser(userId: number): WorkoutLog[] {
      const rows = queryDb
        .select()
        .from(schema.workoutLogs)
        .where(eq(schema.workoutLogs.userId, userId))
        .all()

      return R.map(mapRowToWorkoutLog, rows)
    },

    update(id: number, sets: WorkoutSet[]): WorkoutLog | undefined {
      const updated = queryDb
        .update(schema.workoutLogs)
        .set({ sets: JSON.stringify(sets) })
        .where(eq(schema.workoutLogs.id, id))
        .returning({
          id: schema.workoutLogs.id,
          userId: schema.workoutLogs.userId,
          exerciseId: schema.workoutLogs.exerciseId,
          date: schema.workoutLogs.date,
          sets: schema.workoutLogs.sets,
          createdAt: schema.workoutLogs.createdAt,
          updatedAt: schema.workoutLogs.updatedAt,
        })
        .get()

      if (!updated) return undefined
      return mapRowToWorkoutLog(updated)
    },

    delete(id: number): void {
      queryDb
        .delete(schema.workoutLogs)
        .where(eq(schema.workoutLogs.id, id))
        .run()
    },

    findByDayOfWeek(userId: number, dayOfWeek: number): { exerciseId: number; exerciseName: string; lastLog?: WorkoutLog }[] {
      const routineRows = queryDb
        .select({
          exerciseId: schema.userRoutines.exerciseId,
        })
        .from(schema.userRoutines)
        .where(eq(schema.userRoutines.dayOfWeek, dayOfWeek))
        .all()

      if (R.isEmpty(routineRows)) {
        return []
      }

      const exerciseIds: number[] = R.map((r: Record<string, unknown>) => Number(r.exerciseId), routineRows)

      const exerciseRows = queryDb
        .select({
          id: schema.exercises.id,
          name: schema.exercises.name,
        })
        .from(schema.exercises)
        .where(sql`${schema.exercises.id} IN (${sql.join(exerciseIds.map(String), sql`, `)})`)
        .all()

      const exerciseMap: Record<number, string> = {}
      for (const ex of exerciseRows) {
        exerciseMap[Number(ex.id)] = ex.name as string
      }

      const results: { exerciseId: number; exerciseName: string; lastLog?: WorkoutLog }[] = []

      for (const exId of exerciseIds) {
        const row = queryDb
          .select()
          .from(schema.workoutLogs)
          .where(
            and(
              eq(schema.workoutLogs.userId, userId),
              eq(schema.workoutLogs.exerciseId, exId),
            ),
          )
          .orderBy(desc(schema.workoutLogs.date))
          .limit(1)
          .get()

        const lastLog = row ? mapRowToWorkoutLog(row) : undefined

        results.push({
          exerciseId: exId,
          exerciseName: exerciseMap[exId] || 'UNKNOWN',
          lastLog,
        })
      }

      return results
    },

    findLatestForExercise(userId: number, exerciseId: number): WorkoutLog | undefined {
      const row = queryDb
        .select()
        .from(schema.workoutLogs)
        .where(
          and(
            eq(schema.workoutLogs.userId, userId),
            eq(schema.workoutLogs.exerciseId, exerciseId),
          ),
        )
        .orderBy(desc(schema.workoutLogs.date))
        .limit(1)
        .get()

      if (!row) return undefined
      return mapRowToWorkoutLog(row)
    },

    /**
     * The most recent session logged for this exercise on this weekday strictly
     * before `beforeDate`.
     *
     * One query, no loop: the newest row on that weekday before the given date is
     * exactly the first week a week-by-week walk back would reach, so the
     * descending order terminates the search in one round trip. There is no loop
     * here to look for.
     *
     * `weekday` is in the app's own dialect, 0 = Monday .. 6 = Sunday, the dialect
     * `jsDayToAppIndex` produces. SQLite's `%w` is Sunday-first, so the parameter
     * is converted with `(weekday + 1) % 7` before it is compared. The stored
     * `date` is a plain `YYYY-MM-DD` calendar string and is read bare, so no
     * timezone shift can enter; only the caller's bound value passes through
     * `date()`, which answers NULL for anything unparseable and so matches nothing.
     */
    findMostRecentSameWeekdayBefore(
      userId: number,
      exerciseId: number,
      beforeDate: string,
      weekday: number,
    ): WorkoutLog | undefined {
      if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return undefined

      const row = queryDb
        .select()
        .from(schema.workoutLogs)
        .where(
          and(
            eq(schema.workoutLogs.userId, userId),
            eq(schema.workoutLogs.exerciseId, exerciseId),
            sql`${schema.workoutLogs.date} < date(${beforeDate})`,
            sql`CAST(strftime('%w', ${schema.workoutLogs.date}) AS INTEGER) = ${(weekday + 1) % 7}`,
          ),
        )
        .orderBy(desc(schema.workoutLogs.date))
        .limit(1)
        .get()

      if (!row) return undefined
      return mapRowToWorkoutLog(row)
    },

    findHistoryByDate(userId: number): {
      date: string
      logs: {
        id: number
        exerciseId: number
        exerciseName: string
        sets: WorkoutSet[]
        volume: number
      }[]
    }[] {
      const rows = queryDb
        .select({
          logId: schema.workoutLogs.id,
          userId: schema.workoutLogs.userId,
          exerciseId: schema.workoutLogs.exerciseId,
          date: schema.workoutLogs.date,
          sets: schema.workoutLogs.sets,
          exerciseName: schema.exercises.name,
        })
        .from(schema.workoutLogs)
        .leftJoin(schema.exercises, eq(schema.exercises.id, schema.workoutLogs.exerciseId))
        .where(eq(schema.workoutLogs.userId, userId))
        .orderBy(desc(schema.workoutLogs.date))
        .all()

      const mapped = R.map((row: Record<string, unknown>) => {
        // Unwrap Drizzle value objects to ensure plain serializable types
        const logId = row.logId
        const unwrappedLogId = typeof logId === 'object' && logId !== null && 'value' in logId
          ? (logId as { value: number }).value
          : Number(logId)

        const exerciseId = row.exerciseId
        const unwrappedExerciseId = typeof exerciseId === 'object' && exerciseId !== null && 'value' in exerciseId
          ? (exerciseId as { value: number }).value
          : Number(exerciseId)

        // Read door: the stored lines go back out exactly as they came in, as every other read
        // here returns them. The fold is the write path's rule (log-workout.ts collapses before
        // it stores); folding again on the way out would hand a reader one line for what the user
        // logged as several, and stamp a synthesised count onto a legacy line that has none.
        const parsedSets = decodeStoredSets(row.sets)

        return {
          date: row.date as string,
          id: unwrappedLogId,
          exerciseId: unwrappedExerciseId,
          exerciseName: typeof row.exerciseName === 'object' && row.exerciseName !== null && 'value' in row.exerciseName
            ? (row.exerciseName as { value: string }).value
            : (row.exerciseName as string),
          sets: parsedSets,
          volume: calculateVolume(parsedSets),
        }
      }, rows)

      const grouped = R.groupBy((item: typeof mapped[number]) => item.date, mapped)

      return R.values(grouped).map((logItems) => ({
        date: logItems![0].date,
        logs: logItems!.slice().map(({ date: _date, ...rest }) => rest),
      }))
    },
  }
}
