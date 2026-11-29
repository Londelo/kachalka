/**
 * The parts of an unknown thrown value that are safe to spread into a log object.
 * `code` is what a better-sqlite3 fault carries (`SQLITE_BUSY`, `SQLITE_CANTOPEN`);
 * `cause` is what an Error wrapped by another Error carries. A field the thrown value
 * does not have is left absent rather than guessed at, so an absent `code` means the
 * fault was not a driver fault and not that the driver was not asked.
 *
 * Total by design: it is called from inside `catch` blocks, and a formatter that throws
 * there would turn a logged fault into an unhandled rejection.
 */
export type FormattedError = {
  name: string
  message: string
  stack?: string
  code?: string
  cause?: string
}

const UNKNOWN_ERROR_NAME = 'UnknownError'

const describeThrownValue = (value: unknown): string => {
  if (typeof value === 'string') {
    return value
  }

  // Covers null too, and never calls a user-supplied toString() that could throw.
  if (typeof value === 'object') {
    return Object.prototype.toString.call(value)
  }

  return String(value)
}

const readField = (error: object, key: string): unknown => {
  try {
    return Reflect.get(error, key)
  } catch {
    return undefined
  }
}

const describeCause = (cause: unknown): string | undefined => {
  if (cause instanceof Error) {
    return `${cause.name}: ${cause.message}`
  }

  const isDescribable =
    typeof cause === 'string' ||
    typeof cause === 'number' ||
    typeof cause === 'bigint' ||
    typeof cause === 'boolean'

  return isDescribable ? describeThrownValue(cause) : undefined
}

export function formatError(error: unknown): FormattedError {
  if (!(error instanceof Error)) {
    return { name: UNKNOWN_ERROR_NAME, message: describeThrownValue(error) }
  }

  const code = readField(error, 'code')
  const cause = describeCause(readField(error, 'cause'))

  return {
    name: error.name,
    message: error.message,
    ...(error.stack === undefined ? {} : { stack: error.stack }),
    ...(typeof code === 'string' ? { code } : {}),
    ...(cause === undefined ? {} : { cause }),
  }
}
