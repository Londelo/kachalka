export type UserIdCookieVerdict =
  | { status: 'valid'; userId: number }
  | { status: 'absent' }
  | { status: 'empty' }
  | { status: 'malformed' }

const ASCII_DECIMAL_ID = /^[0-9]+$/

const MIN_USER_ID = 1

const isCommanderId = (userId: number): boolean =>
  Number.isSafeInteger(userId) && userId >= MIN_USER_ID

export function parseUserIdCookie(raw: string | undefined | null): UserIdCookieVerdict {
  if (raw === undefined || raw === null) {
    return { status: 'absent' }
  }

  if (typeof raw !== 'string') {
    return { status: 'malformed' }
  }

  const trimmed = raw.trim()

  if (trimmed === '') {
    return { status: 'empty' }
  }

  if (!ASCII_DECIMAL_ID.test(trimmed)) {
    return { status: 'malformed' }
  }

  const userId = Number(trimmed)

  if (!isCommanderId(userId)) {
    return { status: 'malformed' }
  }

  return { status: 'valid', userId }
}
