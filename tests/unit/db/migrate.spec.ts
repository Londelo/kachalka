import { describe, it, expect } from 'vitest'
import { beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import * as migrateModule from '@/db/migrate'

describe('runMigrations', () => {
  it('is exported as a function', () => {
    expect(typeof migrateModule.runMigrations).toBe('function')
  })
})

const MIGRATIONS_DIR = path.join(process.cwd(), 'src', 'db', 'migrations')
const LEGACY_LAST_FILE = '0001_init.sql'
const CLEARED_DAYS_FILE = '0002_cleared_days.sql'

function sortedMigrationFiles(): string[] {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort()
}

function execMigrationFile(db: Database.Database, file: string): void {
  db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8'))
}

function execMigrationFilesThrough(db: Database.Database, lastFile: string): void {
  for (const file of sortedMigrationFiles()) {
    execMigrationFile(db, file)
    if (file === lastFile) return
  }
}

function sqlTableNames(db: Database.Database): string[] {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table'")
    .all() as { name: string }[]
  return rows.map((row) => row.name)
}

function countRows(db: Database.Database, table: string): number {
  return (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
}

function addCommander(db: Database.Database, name: string): number {
  return db.prepare('INSERT INTO users (name) VALUES (?)').run(name).lastInsertRowid as number
}

function clearedDayIndexNames(db: Database.Database): string[] {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='cleared_days'")
    .all() as { name: string }[]
  return rows.map((row) => row.name)
}

describe('runMigrations — cleared_days', () => {
  let db: Database.Database

  beforeEach(() => {
    db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
  })

  afterEach(() => {
    db.close()
  })

  it('creates cleared_days on a fresh database', () => {
    migrateModule.runMigrations(db)
    expect(sqlTableNames(db)).toContain('cleared_days')
  })

  it('still creates the four original tables now that a fifth was added', () => {
    migrateModule.runMigrations(db)
    expect(sqlTableNames(db)).toEqual(
      expect.arrayContaining(['users', 'exercises', 'user_routines', 'workout_logs', 'cleared_days']),
    )
  })

  it('creates cleared_days on a legacy four-table database that lacks it', () => {
    execMigrationFilesThrough(db, LEGACY_LAST_FILE)
    expect(sqlTableNames(db)).not.toContain('cleared_days')
    addCommander(db, 'legacy-commander')

    migrateModule.runMigrations(db)

    expect(sqlTableNames(db)).toContain('cleared_days')
    expect(countRows(db, 'users')).toBe(1)
  })

  it('leaves the table and its rows alone across repeated calls', () => {
    migrateModule.runMigrations(db)
    const commander = addCommander(db, 'repeat-commander')
    db.prepare('INSERT INTO cleared_days (user_id, date) VALUES (?, ?)').run(commander, '2026-12-07')

    expect(() => {
      migrateModule.runMigrations(db)
      migrateModule.runMigrations(db)
    }).not.toThrow()

    expect(sqlTableNames(db)).toContain('cleared_days')
    expect(countRows(db, 'cleared_days')).toBe(1)
  })

  it('returns early on a fully migrated database without destroying the sentinel row', () => {
    for (const file of sortedMigrationFiles()) execMigrationFile(db, file)
    const commander = addCommander(db, 'sentinel-commander')
    db.prepare('INSERT INTO cleared_days (user_id, date) VALUES (?, ?)').run(commander, '2026-11-30')

    expect(() => migrateModule.runMigrations(db)).not.toThrow()

    expect(db.prepare('SELECT user_id, date FROM cleared_days').all()).toEqual([
      { user_id: commander, date: '2026-11-30' },
    ])
  })

  it('re-runs the cleared_days migration file over an existing table without throwing', () => {
    execMigrationFilesThrough(db, LEGACY_LAST_FILE)
    execMigrationFile(db, CLEARED_DAYS_FILE)

    expect(() => execMigrationFile(db, CLEARED_DAYS_FILE)).not.toThrow()

    expect(clearedDayIndexNames(db)).toEqual(expect.arrayContaining(['cleared_day_unique']))
    expect(clearedDayIndexNames(db).filter((name) => name === 'cleared_day_unique')).toHaveLength(1)
  })

  it('rejects a second row for the same commander and date', () => {
    migrateModule.runMigrations(db)
    const commander = addCommander(db, 'unique-commander')
    const insert = db.prepare('INSERT INTO cleared_days (user_id, date) VALUES (?, ?)')
    insert.run(commander, '2026-12-05')

    expect(() => insert.run(commander, '2026-12-05')).toThrow(
      /UNIQUE constraint failed: cleared_days\.user_id, cleared_days\.date/,
    )
  })

  it('allows the same date under two different commanders', () => {
    migrateModule.runMigrations(db)
    const first = addCommander(db, 'first-commander')
    const second = addCommander(db, 'second-commander')
    const insert = db.prepare('INSERT INTO cleared_days (user_id, date) VALUES (?, ?)')

    expect(() => {
      insert.run(first, '2026-12-05')
      insert.run(second, '2026-12-05')
    }).not.toThrow()

    expect(countRows(db, 'cleared_days')).toBe(2)
  })

  it('rejects a user_id with no matching users row', () => {
    migrateModule.runMigrations(db)
    db.pragma('foreign_keys = ON')
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1)

    expect(() =>
      db.prepare('INSERT INTO cleared_days (user_id, date) VALUES (?, ?)').run(4242, '2026-12-05'),
    ).toThrow(/FOREIGN KEY constraint failed/)
  })

  it('applies a non-null created_at when the insert omits it', () => {
    migrateModule.runMigrations(db)
    const commander = addCommander(db, 'stamped-commander')

    db.prepare('INSERT INTO cleared_days (user_id, date) VALUES (?, ?)').run(commander, '2026-12-01')

    const row = db.prepare('SELECT created_at FROM cleared_days').get() as { created_at: unknown } | undefined
    expect(row).toBeDefined()
    expect(row?.created_at).not.toBeNull()
    expect(row?.created_at).toBeDefined()
  })

  it('surfaces a failing migration file instead of swallowing it', () => {
    db.exec(
      'CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, is_active INTEGER NOT NULL DEFAULT 1)',
    )

    expect(() => migrateModule.runMigrations(db)).toThrow(/already exists/)
  })
})
