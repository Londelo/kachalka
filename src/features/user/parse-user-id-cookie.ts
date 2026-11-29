export type UserIdCookieVerdict =
  | { status: 'valid'; userId: number }
  | { status: 'absent' }
  | { status: 'empty' }
  | { status: 'malformed' }

const ASCII_DECIMAL_ID = /^[0-9]+$/

// A commander id is a positive integer. This is the one place that rule is stated for a
// saved value, and it is the same rule commander-identity.ts enforces on identified(): a
// value the entity would refuse can never be read back out of the cookie as usable.
//
// Rejecting 0 here instead of letting it through is what keeps the reason honest. A saved
// '0' was never a choice anyone could have made, so looking it up answers 'nobody with that
// id exists' and reports the person's saved choice as a commander that was deleted — a
// wasted query and the wrong cause for the one thing this verdict exists to distinguish.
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
