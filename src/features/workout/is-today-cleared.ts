import type { ClearedDayRepository } from './cleared-day-repository'
import { createClearedDayKey } from './cleared-day'

// The same-weekday copy injects only on 'not-cleared': both 'cleared' and 'lookup-failed' mean inject nothing, so a store that will not answer can never re-fill a day a commander deliberately cleared.
export type TodayClearedVerdict =
  | { status: 'cleared' }
  | { status: 'not-cleared' }
  | { status: 'lookup-failed'; error: string }

export function checkTodayClearedUseCase(clearedDayRepo: ClearedDayRepository) {
  return {
    execute(userId: number, date: string): TodayClearedVerdict {
      const key = createClearedDayKey(userId, date)

      try {
        const marker = clearedDayRepo.find(key.userId, key.date)
        const verdict: TodayClearedVerdict = marker
          ? { status: 'cleared' }
          : { status: 'not-cleared' }

        return Object.freeze(verdict)
      } catch (e) {
        const message = e instanceof Error && e.message ? e.message : 'Unknown error'
        const verdict: TodayClearedVerdict = { status: 'lookup-failed', error: message }

        return Object.freeze(verdict)
      }
    },
  }
}
