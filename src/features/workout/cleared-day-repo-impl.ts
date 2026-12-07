import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { and, eq } from 'drizzle-orm'
import * as schema from '@/db/schema'
import type { ClearedDay } from './cleared-day'
import { createClearedDayKey } from './cleared-day'
import type { ClearedDayRepository } from './cleared-day-repository'

function unwrap<T>(value: unknown): T {
  if (typeof value === 'object' && value !== null && 'value' in value) {
    return (value as { value: T }).value
  }
  return value as T
}

function mapRowToClearedDay(row: Record<string, unknown>): ClearedDay {
  const createdAt = unwrap<unknown>(row.createdAt)

  return {
    id: Number(unwrap<unknown>(row.id)),
    userId: Number(unwrap<unknown>(row.userId)),
    date: String(unwrap<unknown>(row.date)),
    createdAt: createdAt instanceof Date ? createdAt.toISOString() : String(createdAt),
  }
}

export function createSqliteClearedDayRepository(db: ReturnType<typeof Database>): ClearedDayRepository {
  const queryDb = drizzle(db, { schema })

  function selectRow(userId: number, date: string) {
    return queryDb
      .select()
      .from(schema.clearedDays)
      .where(
        and(
          eq(schema.clearedDays.userId, userId),
          eq(schema.clearedDays.date, date),
        ),
      )
      .limit(1)
      .get()
  }

  return {
    find(userId: number, date: string): ClearedDay | undefined {
      const key = createClearedDayKey(userId, date)

      const row = selectRow(key.userId, key.date)
      if (!row) return undefined
      return mapRowToClearedDay(row)
    },

    mark(userId: number, date: string): ClearedDay {
      const key = createClearedDayKey(userId, date)

      queryDb
        .insert(schema.clearedDays)
        .values({ userId: key.userId, date: key.date })
        .onConflictDoNothing({
          target: [schema.clearedDays.userId, schema.clearedDays.date],
        })
        .run()

      const row = selectRow(key.userId, key.date)
      if (!row) {
        throw new Error('cleared day row missing after mark')
      }
      return mapRowToClearedDay(row)
    },

    unmark(userId: number, date: string): void {
      const key = createClearedDayKey(userId, date)

      queryDb
        .delete(schema.clearedDays)
        .where(
          and(
            eq(schema.clearedDays.userId, key.userId),
            eq(schema.clearedDays.date, key.date),
          ),
        )
        .run()
    },
  }
}
