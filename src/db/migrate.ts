import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import { getDatabase } from '@/config/db'

const REQUIRED_TABLES = ['users', 'exercises', 'user_routines', 'workout_logs', 'cleared_days']

const MIGRATIONS: { file: string; creates: string[] }[] = [
  {
    file: '0000_square_shadowcat.sql',
    creates: ['users', 'exercises', 'user_routines', 'workout_logs'],
  },
  {
    file: '0001_init.sql',
    creates: ['users', 'exercises', 'user_routines', 'workout_logs'],
  },
  { file: '0002_cleared_days.sql', creates: ['cleared_days'] },
]

function alreadyApplied(file: string, tableNames: string[]): boolean {
  const migration = MIGRATIONS.find((m) => m.file === file)
  return migration !== undefined && migration.creates.every((t) => tableNames.includes(t))
}

export function runMigrations(db?: ReturnType<typeof Database>): void {
  const instance = db ?? getDatabase()
  const dbInstance = instance as ReturnType<typeof Database>

  const tables = dbInstance
    .prepare("SELECT name FROM sqlite_master WHERE type='table'")
    .all() as { name: string }[]
  const tableNames = tables.map((t) => t.name)

  const needsMigration = REQUIRED_TABLES.some((t) => !tableNames.includes(t))
  if (!needsMigration) return

  const migrationsDir = path.join(process.cwd(), 'src', 'db', 'migrations')
  const sqlFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort()

  for (const file of sqlFiles) {
    if (alreadyApplied(file, tableNames)) continue

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8')
    try {
      dbInstance.exec(sql)
    } catch (error) {
      console.error(`Migration failed on ${file}:`, error)
      throw error
    }
  }
}
