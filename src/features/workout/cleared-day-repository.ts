import type { ClearedDay } from './cleared-day'

export interface ClearedDayRepository {
  find(userId: number, date: string): ClearedDay | undefined
  mark(userId: number, date: string): ClearedDay
  unmark(userId: number, date: string): void
}
