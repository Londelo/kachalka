import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import Database from 'better-sqlite3'
import { createSqliteClearedDayRepository } from '@/features/workout/cleared-day-repo-impl'
import type { ClearedDayRepository } from '@/features/workout/cleared-day-repository'

const D = '2026-12-05'
const OTHER_D = '2026-12-06'
const ISO_8601 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

let db: Database.Database | undefined
let repo: ClearedDayRepository

function resetDb(): void {
  if (db) db.close()
  db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
            created_at INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    )
  `)
  db.exec(`
    CREATE TABLE exercises (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    )
  `)
  db.exec(`
    CREATE TABLE user_routines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      exercise_id INTEGER NOT NULL REFERENCES exercises(id),
      day_of_week INTEGER NOT NULL,
      created_at INTEGER NOT NULL DEFAULT 0,
      UNIQUE(user_id, exercise_id, day_of_week)
    )
  `)
  db.exec(`
    CREATE TABLE workout_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      exercise_id INTEGER NOT NULL REFERENCES exercises(id),
      date TEXT NOT NULL,
      sets TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0
    )
  `)
  db.exec(`
    CREATE TABLE cleared_days (
      id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      user_id integer NOT NULL,
      date text NOT NULL,
      created_at integer DEFAULT '"2026-12-07T16:17:57.602Z"' NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE no action ON DELETE no action
    )
  `)
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS cleared_day_unique ON cleared_days (user_id, date)`)
  db.prepare('INSERT INTO users (id, name) VALUES (1, ?)').run('Alice')
  db.prepare('INSERT INTO users (id, name) VALUES (2, ?)').run('Bob')
  repo = createSqliteClearedDayRepository(db)
}

const rows = (): { id: number; user_id: number; date: string; created_at: number }[] =>
  db!.prepare('SELECT id, user_id, date, created_at FROM cleared_days ORDER BY id').all() as {
    id: number
    user_id: number
    date: string
    created_at: number
  }[]

const rowCount = (): number =>
  (db!.prepare('SELECT COUNT(*) AS n FROM cleared_days').get() as { n: number }).n

describe('createSqliteClearedDayRepository', () => {
  beforeEach(() => {
    resetDb()
  })

  afterEach(() => {
    if (db) db.close()
  })

  describe('the factory', () => {
    it('returns exactly the three interface methods and nothing else', () => {
      expect(Object.keys(repo).sort()).toEqual(['find', 'mark', 'unmark'])
      expect(Object.getOwnPropertyNames(repo).sort()).toEqual(['find', 'mark', 'unmark'])
      expect(typeof repo.find).toBe('function')
      expect(typeof repo.mark).toBe('function')
      expect(typeof repo.unmark).toBe('function')
    })

    it('reaches only the cleared_days table — it works on a database holding nothing else', () => {
      // The deletion of today's logs belongs to the clear-today use case, so a door
      // that reached into workout_logs would be doing another module's job with
      // nobody's permission. With those tables absent, any such reach is an error.
      const bare = new Database(':memory:')
      bare.pragma('foreign_keys = ON')
      bare.exec(
        `CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL DEFAULT 0, is_active INTEGER NOT NULL DEFAULT 1)`,
      )
      bare.exec(`
        CREATE TABLE cleared_days (
          id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
          user_id integer NOT NULL,
          date text NOT NULL,
          created_at integer DEFAULT '"2026-12-07T16:17:57.602Z"' NOT NULL,
          FOREIGN KEY (user_id) REFERENCES users(id) ON UPDATE no action ON DELETE no action
        )
      `)
      bare.exec(`CREATE UNIQUE INDEX IF NOT EXISTS cleared_day_unique ON cleared_days (user_id, date)`)
      bare.prepare('INSERT INTO users (id, name) VALUES (1, ?)').run('Alice')

      const bareRepo = createSqliteClearedDayRepository(bare)

      expect(() => bareRepo.mark(1, D)).not.toThrow()
      expect(bareRepo.find(1, D)?.date).toBe(D)
      expect(() => bareRepo.unmark(1, D)).not.toThrow()
      bare.close()
    })
  })

  describe('find', () => {
    it('answers undefined on an empty table — absence is the normal answer and means not cleared', () => {
      expect(repo.find(1, D)).toBeUndefined()
    })

    it('never throws on absence', () => {
      expect(() => repo.find(1, D)).not.toThrow()
      expect(() => repo.find(999, '2020-01-01')).not.toThrow()
    })

    it('returns the very row mark stored, field for field', () => {
      const marked = repo.mark(1, D)

      expect(repo.find(1, D)).toStrictEqual(marked)
    })

    it('answers undefined for a date nobody cleared beside one somebody did', () => {
      repo.mark(1, D)

      expect(repo.find(1, '2026-12-07')).toBeUndefined()
    })
  })

  describe('mark', () => {
    it('inserts and returns the persisted row with its real id and an ISO timestamp', () => {
      const marked = repo.mark(1, D)

      expect(marked.userId).toBe(1)
      expect(marked.date).toBe(D)
      expect(Number.isInteger(marked.id)).toBe(true)
      expect(marked.id).toBeGreaterThan(0)
      expect(typeof marked.createdAt).toBe('string')
      expect(marked.createdAt).toMatch(ISO_8601)
      expect(new Date(marked.createdAt).toISOString()).toBe(marked.createdAt)
    })

    it('returns the row it just wrote, matching the stored bytes', () => {
      const marked = repo.mark(1, D)

      expect(rows()).toHaveLength(1)
      expect(rows()[0]).toMatchObject({ id: marked.id, user_id: 1, date: D })
      expect(rows()[0].created_at).toBe(Math.floor(new Date(marked.createdAt).getTime() / 1000))
    })

    it('is idempotent: a second mark does not throw, leaves one row, and returns the same id', () => {
      const first = repo.mark(1, D)

      let second!: ReturnType<ClearedDayRepository['mark']>
      expect(() => {
        second = repo.mark(1, D)
      }).not.toThrow()

      expect(rowCount()).toBe(1)
      expect(second.id).toBe(first.id)
      expect(second).toStrictEqual(first)
    })

    it('leaves the stored created_at untouched across a repeat mark', () => {
      repo.mark(1, D)
      const before = rows()[0].created_at

      repo.mark(1, D)

      expect(rows()).toHaveLength(1)
      expect(rows()[0].created_at).toBe(before)
    })

    it('returns the original row on the conflict path, not a re-stamped one', () => {
      // Epoch-second granularity makes two marks in the same second indistinguishable,
      // so a plain repeat cannot tell "keep the existing row" from "delete and
      // re-insert" or from an onConflictDoUpdate. A sentinel in the past can: any
      // write on the conflict path moves it, and only a true no-op conflict leaves it.
      const first = repo.mark(1, D)
      db!.prepare('UPDATE cleared_days SET created_at = ? WHERE user_id = 1 AND date = ?').run(
        1_000_000_000,
        D,
      )

      const second = repo.mark(1, D)

      expect(second.id).toBe(first.id)
      expect(second.createdAt).toBe(new Date(1_000_000_000 * 1000).toISOString())
      expect(rows()[0].created_at).toBe(1_000_000_000)
    })

    it('enforces the foreign key to users on insert', () => {
      expect(db!.pragma('foreign_keys', { simple: true })).toBe(1)

      expect(() => repo.mark(999, D)).toThrow(/FOREIGN KEY constraint failed/i)
      expect(rowCount()).toBe(0)
    })

    it('reports rather than returns undefined when the row is missing after the insert', () => {
      // The guard is unreachable through the door's own SQL, so the store is made to
      // swallow the row the insert just wrote. Without the guard this returns
      // undefined and the caller believes a marker exists that does not.
      db!.exec(
        `CREATE TRIGGER vanish AFTER INSERT ON cleared_days BEGIN DELETE FROM cleared_days WHERE id = new.id; END`,
      )

      expect(() => repo.mark(1, D)).toThrow(/cleared day row missing after mark/)
    })
  })

  describe('unmark', () => {
    it('removes the marker and returns void', () => {
      repo.mark(1, D)

      expect(repo.unmark(1, D)).toBeUndefined()
      expect(repo.find(1, D)).toBeUndefined()
      expect(rowCount()).toBe(0)
    })

    it('is a no-op on an absent row: it does not throw and the table is unchanged', () => {
      const before = rows()

      let result!: void
      expect(() => {
        result = repo.unmark(1, '2026-01-01')
      }).not.toThrow()

      expect(result).toBeUndefined()
      expect(rows()).toEqual(before)
      expect(rowCount()).toBe(0)
    })

    it('is a no-op on a second unmark of the same key', () => {
      repo.mark(1, D)
      repo.unmark(1, D)

      expect(() => repo.unmark(1, D)).not.toThrow()
      expect(rowCount()).toBe(0)
    })

    it('deletes only its own commander row when another holds the same date', () => {
      repo.mark(1, D)
      repo.mark(2, D)

      repo.unmark(1, D)

      expect(rowCount()).toBe(1)
      expect(repo.find(1, D)).toBeUndefined()
      expect(repo.find(2, D)).toBeDefined()
      expect(repo.find(2, D)?.userId).toBe(2)
    })

    it('leaves the same commander other days alone', () => {
      repo.mark(1, D)
      repo.mark(1, OTHER_D)

      repo.unmark(1, D)

      expect(repo.find(1, D)).toBeUndefined()
      expect(repo.find(1, OTHER_D)?.date).toBe(OTHER_D)
      expect(rowCount()).toBe(1)
    })
  })

  describe('isolation', () => {
    it('keeps two commanders’ markers on the same date apart, in both directions', () => {
      const mine = repo.mark(1, D)
      const theirs = repo.mark(2, D)

      expect(rowCount()).toBe(2)
      expect(repo.find(1, D)).toStrictEqual(mine)
      expect(repo.find(2, D)).toStrictEqual(theirs)
      expect(mine.id).not.toBe(theirs.id)
    })

    it('hides commander 1’s marker from commander 2', () => {
      repo.mark(1, D)

      expect(repo.find(2, D)).toBeUndefined()
    })

    it('hides commander 2’s marker from commander 1', () => {
      repo.mark(2, D)

      expect(repo.find(1, D)).toBeUndefined()
    })

    it('keeps one commander’s two days apart, each find returning only its own', () => {
      const first = repo.mark(1, D)
      const second = repo.mark(1, OTHER_D)

      expect(rowCount()).toBe(2)
      expect(repo.find(1, D)).toStrictEqual(first)
      expect(repo.find(1, OTHER_D)).toStrictEqual(second)
    })

    it('lets a commander re-mark a date the moment it is cleared, with a fresh row', () => {
      // The unique index must release the key on delete: a marker that left a ghost
      // behind would make CLEAR TODAY permanently unpressable for that day.
      const first = repo.mark(1, D)
      repo.unmark(1, D)

      const again = repo.mark(1, D)

      expect(rowCount()).toBe(1)
      expect(again.id).not.toBe(first.id)
      expect(again.date).toBe(D)
      expect(repo.find(1, D)).toStrictEqual(again)
    })
  })

  describe('the returned row is wire-safe', () => {
    it('survives a JSON round-trip with no Drizzle value wrapper anywhere', () => {
      const marked = repo.mark(1, D)

      const serialized = JSON.parse(JSON.stringify(marked))

      expect(serialized).toStrictEqual({
        id: marked.id,
        userId: 1,
        date: D,
        createdAt: marked.createdAt,
      })
      expect(Object.keys(marked).sort()).toEqual(['createdAt', 'date', 'id', 'userId'])
      expect(typeof marked.id).toBe('number')
      expect(typeof marked.userId).toBe('number')
      expect(typeof marked.date).toBe('string')
      expect(typeof marked.createdAt).toBe('string')
      expect(marked.createdAt).toMatch(ISO_8601)
      expect(new Date(serialized.createdAt).toISOString()).toBe(marked.createdAt)
    })

    it('hands find the same wire-safe shape mark gave', () => {
      repo.mark(1, D)

      const found = repo.find(1, D)!

      expect(() => JSON.stringify(found)).not.toThrow()
      expect(JSON.parse(JSON.stringify(found))).toStrictEqual(found)
    })
  })

  describe('key validation is delegated before any SQL runs', () => {
    const cases: { name: string; call: (r: ClearedDayRepository) => unknown; message: RegExp }[] = [
      { name: 'mark with a date the calendar does not have', call: (r) => r.mark(1, '2026-02-30'), message: /calendar date/ },
      { name: 'mark with a zero id', call: (r) => r.mark(0, D), message: /positive integer/ },
      { name: 'find with a date the calendar does not have', call: (r) => r.find(1, '2026-02-30'), message: /calendar date/ },
      { name: 'find with a zero id', call: (r) => r.find(0, D), message: /positive integer/ },
      { name: 'unmark with a thirteenth month', call: (r) => r.unmark(1, '2026-13-01'), message: /calendar date/ },
      { name: 'unmark with a zero id', call: (r) => r.unmark(0, D), message: /positive integer/ },
    ]

    it.each(cases)('rejects $name and issues no SQL', ({ call, message }) => {
      // prepare() is the only door to SQLite, so zero calls is the witness that the
      // key was judged before a statement was ever built — not merely that the
      // statement happened to match nothing.
      const spy = vi.spyOn(db!, 'prepare')

      expect(() => call(repo)).toThrow(message)
      expect(spy).not.toHaveBeenCalled()
      expect(rowCount()).toBe(0)

      spy.mockRestore()
    })

    it('rejects a non-integer id rather than letting SQLite coerce it', () => {
      const spy = vi.spyOn(db!, 'prepare')

      expect(() => repo.mark(1.5, D)).toThrow(/positive integer/)
      expect(spy).not.toHaveBeenCalled()

      spy.mockRestore()
    })
  })
})
