import { jsDayToAppIndex } from '@/shared/utils/date'

// Both helpers take the zone as an argument: a spec seeds a routine day and asserts a
// stored date against the clock it is judging, never the machine's by default. The day
// comes straight off Intl rather than the app's own formatter, so a spec can accuse the
// page of stamping the wrong clock without being judged by that clock.

export function dateInZone(timeZone: string, instant: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant)

  const read = (kind: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === kind)?.value ?? ''

  const year = read('year')
  const month = read('month')
  const day = read('day')
  if (year.length !== 4 || month.length !== 2 || day.length !== 2) {
    throw new Error(`Intl gave a malformed calendar day for ${timeZone}: ${year}-${month}-${day}`)
  }

  return `${year}-${month}-${day}`
}

export function appDayIndexInZone(timeZone: string, instant: Date = new Date()): number {
  const [year, month, day] = dateInZone(timeZone, instant).split('-').map(Number)
  return jsDayToAppIndex(new Date(Date.UTC(year, month - 1, day)).getUTCDay())
}
