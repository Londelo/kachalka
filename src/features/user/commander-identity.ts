/**
 * The four causes a commander verdict can come back unidentified for. Consumers switch on
 * these strings, so a cause is added here and nowhere else, and only when something in
 * `src/` can actually return it.
 *
 * `unreadable` and `lookup-failed` are kept apart because their remedies differ: the first
 * means the person's own saved value is junk, so bouncing them to the picker is the only
 * remedy there is; the second means the saved value was fine and the store would not
 * answer, so the fault is operational and a retry can clear it. Both still bounce — the
 * guard downstream treats every arm as unidentified.
 */
export type UnidentifiedReason =
  | 'no-choice'
  | 'deleted'
  | 'unreadable'
  | 'lookup-failed'

export type CommanderIdentity =
  | { status: 'identified'; userId: number; name: string }
  | { status: 'unidentified'; reason: UnidentifiedReason }

export function identified(userId: number, name: string): CommanderIdentity {
  if (typeof userId !== 'number' || !Number.isInteger(userId) || userId < 1) {
    throw new Error(`CommanderIdentity userId must be a positive integer, got: ${userId}`)
  }

  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new Error('CommanderIdentity name must be a non-blank string')
  }

  return Object.freeze({ status: 'identified', userId, name })
}

export function unidentified(reason: UnidentifiedReason): CommanderIdentity {
  return Object.freeze({ status: 'unidentified', reason })
}

export function isIdentified(
  identity: CommanderIdentity,
): identity is { status: 'identified'; userId: number; name: string } {
  return identity.status === 'identified'
}

export function isUnidentified(
  identity: CommanderIdentity,
): identity is { status: 'unidentified'; reason: UnidentifiedReason } {
  return identity.status === 'unidentified'
}
