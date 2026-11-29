export type UserIdCookieVerdict =
  | { status: 'valid'; userId: number }
  | { status: 'absent' }
  | { status: 'empty' }
  | { status: 'malformed' }

const ASCII_DECIMAL_ID = /^[0-9]+$/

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

  if (!Number.isSafeInteger(userId)) {
    return { status: 'malformed' }
  }

  return { status: 'valid', userId }
}

export function parseUserIdCookieValue(raw: string | undefined): number | null {
  const verdict = parseUserIdCookie(raw)

  if (verdict.status !== 'valid' || verdict.userId === 0) {
    return null
  }

  return verdict.userId
}
