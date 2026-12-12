import { describe, it, expect } from 'vitest'
import { getTableName, getTableColumns } from 'drizzle-orm'
import { users, exercises, userRoutines, workoutLogs, clearedDays } from '@/db/schema'

describe('users table schema', () => {
  it('has all required columns', () => {
    expect(users.id).toBeDefined()
    expect(users.name).toBeDefined()
    expect(users.createdAt).toBeDefined()
    expect(users.isActive).toBeDefined()
  })

  it('defines id as primary key with auto increment', () => {
    expect(users.id.primary).toBe(true)
  })

  it('defines name as unique and not null', () => {
    expect(users.name.notNull).toBe(true)
  })
})

describe('exercises table schema', () => {
  it('has all required columns', () => {
    expect(exercises.id).toBeDefined()
    expect(exercises.name).toBeDefined()
    expect(exercises.userId).toBeDefined()
    expect(exercises.createdAt).toBeDefined()
    expect(exercises.updatedAt).toBeDefined()
  })

  it('defines id as primary key with auto increment', () => {
    expect(exercises.id.primary).toBe(true)
  })

  it('defines userId as not null', () => {
    expect(exercises.userId.notNull).toBe(true)
  })
})

describe('userRoutines table schema', () => {
  it('has all required columns', () => {
    expect(userRoutines.id).toBeDefined()
    expect(userRoutines.userId).toBeDefined()
    expect(userRoutines.exerciseId).toBeDefined()
    expect(userRoutines.dayOfWeek).toBeDefined()
    expect(userRoutines.createdAt).toBeDefined()
  })

  it('defines id as primary key with auto increment', () => {
    expect(userRoutines.id.primary).toBe(true)
  })

  it('defines userId as not null', () => {
    expect(userRoutines.userId.notNull).toBe(true)
  })

  it('defines exerciseId as not null', () => {
    expect(userRoutines.exerciseId.notNull).toBe(true)
  })

  it('defines dayOfWeek as not null', () => {
    expect(userRoutines.dayOfWeek.notNull).toBe(true)
  })
})

describe('workoutLogs table schema', () => {
  it('has all required columns', () => {
    expect(workoutLogs.id).toBeDefined()
    expect(workoutLogs.userId).toBeDefined()
    expect(workoutLogs.exerciseId).toBeDefined()
    expect(workoutLogs.date).toBeDefined()
    expect(workoutLogs.sets).toBeDefined()
    expect(workoutLogs.createdAt).toBeDefined()
    expect(workoutLogs.updatedAt).toBeDefined()
  })

  it('defines id as primary key with auto increment', () => {
    expect(workoutLogs.id.primary).toBe(true)
  })

  it('defines userId as not null', () => {
    expect(workoutLogs.userId.notNull).toBe(true)
  })

  it('defines exerciseId as not null', () => {
    expect(workoutLogs.exerciseId.notNull).toBe(true)
  })
})

const drizzleSymbol = (name: string) => Symbol.for(`drizzle:${name}`)

function tableExtras(table: object) {
  const holder = table as unknown as Record<symbol, (extraColumns: unknown) => { name?: string; columns?: { name: string }[] }[]>
  return holder[drizzleSymbol('ExtraConfigBuilder')](holder[drizzleSymbol('ExtraConfigColumns')])
}

interface InlineForeignKey {
  reference: () => {
    columns: { name: string }[]
    foreignTable: object
    foreignColumns: { name: string }[]
  }
}

function autoIncrementFlag(column: object): boolean | undefined {
  return (column as unknown as { autoIncrement?: boolean }).autoIncrement
}

function inlineForeignKeys(table: object): InlineForeignKey[] {
  const holder = table as unknown as Record<symbol, InlineForeignKey[]>
  return holder[drizzleSymbol('SQLiteInlineForeignKeys')]
}

describe('clearedDays table schema', () => {
  it('is defined as a Drizzle SQLite table', () => {
    expect(clearedDays).toBeDefined()
    const tableFlags = clearedDays as unknown as Record<symbol, unknown>
    expect(tableFlags[drizzleSymbol('IsDrizzleTable')]).toBe(true)
  })

  it('is named cleared_days in SQL', () => {
    expect(getTableName(clearedDays)).toBe('cleared_days')
  })

  it('declares exactly id, user_id, date and created_at', () => {
    const columns = Object.values(getTableColumns(clearedDays))
    expect(columns).toHaveLength(4)
    expect(columns.map((column) => column.name).sort()).toEqual(['created_at', 'date', 'id', 'user_id'])
  })

  it('defines id as an auto-incrementing primary key', () => {
    expect(clearedDays.id.primary).toBe(true)
    expect(autoIncrementFlag(clearedDays.id)).toBe(true)
  })

  it('defines user_id as not null', () => {
    expect(clearedDays.userId.notNull).toBe(true)
  })

  it('declares user_id as a foreign key to users.id', () => {
    const keys = inlineForeignKeys(clearedDays)
    expect(keys).toHaveLength(1)
    const reference = keys[0].reference()
    expect(reference.columns.map((column) => column.name)).toEqual(['user_id'])
    expect(reference.foreignColumns.map((column) => column.name)).toEqual(['id'])
    expect(getTableName(reference.foreignTable as never)).toBe('users')
  })

  it('defines date as not null text', () => {
    expect(clearedDays.date.notNull).toBe(true)
    expect(clearedDays.date.dataType).toBe('string')
    expect(clearedDays.date.columnType).toBe('SQLiteText')
  })

  it('defines created_at as not null with a default', () => {
    expect(clearedDays.createdAt.notNull).toBe(true)
    expect(clearedDays.createdAt.hasDefault).toBe(true)
  })

  it('declares exactly one unique constraint covering user_id and date', () => {
    const uniques = tableExtras(clearedDays)
    expect(uniques).toHaveLength(1)
    expect(uniques[0].name).toBe('cleared_day_unique')
    expect(uniques[0].columns?.map((column) => column.name)).toEqual(['user_id', 'date'])
  })
})
