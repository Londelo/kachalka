export type ClearedDayKey = Readonly<{ userId: number; date: string }>

export type ClearedDay = {
  id: number
  userId: number
  date: string
  createdAt: string
}

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function isRealCalendarDate(date: string): boolean {
  if (!DATE_SHAPE.test(date)) {
    return false
  }

  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  const day = Number(date.slice(8, 10))

  if (month < 1 || month > 12) {
    return false
  }

  const daysInMonth = month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1]

  return day >= 1 && day <= daysInMonth
}

/**
 * The one authored sentence behind "this commander cleared this day" — every
 * read and write of the marker passes through here so the rule is never
 * re-derived at a call site.
 *
 * `userId` is judged before `date` so a call that is wrong twice over reports
 * the id, the thing the person can actually act on.
 *
 * The id floor is 1, not 0: the app already refuses a saved cookie id of `'0'`
 * rather than looking it up, because a value nobody could have chosen is not a
 * commander who was deleted. A marker must not become writable under that id
 * either.
 */
export function createClearedDayKey(userId: number, date: string): ClearedDayKey {
  if (!Number.isInteger(userId) || userId < 1) {
    throw new Error('userId must be a positive integer')
  }

  if (!isRealCalendarDate(date)) {
    throw new Error('date must be a valid YYYY-MM-DD calendar date')
  }

  return Object.freeze({ userId, date })
}
