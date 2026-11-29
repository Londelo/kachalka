import { cookies } from 'next/headers'
import { getDatabase } from '@/config/db'
import { createSqliteUserRepository } from '@/features/user/user-repo-impl'
import { parseUserIdCookie, type UserIdCookieVerdict } from '@/features/user/parse-user-id-cookie'
import {
  identified,
  unidentified,
  type CommanderIdentity,
} from '@/features/user/commander-identity'
import type { User } from '@/features/user/user-entity'
import { formatError } from '@/shared/utils/format-error'

export type ResolveCommanderDeps = {
  readUserIdCookie: () => string | undefined | Promise<string | undefined>
  findUserById: (id: number) => User | undefined
}

const USER_ID_COOKIE_NAME = 'kachalka.userId'

// This repo has no logger, so a colon-namespaced console.error is the only trace this
// path leaves. Without it a database fault and a corrupt cookie are indistinguishable
// from outside the process.
const LOG_TAG = 'kachalka:user:resolveCommander:findUserById'

export function createResolveCommander(deps: ResolveCommanderDeps) {
  return {
    async execute(): Promise<CommanderIdentity> {
      const raw = await deps.readUserIdCookie()
      const parsed: UserIdCookieVerdict = parseUserIdCookie(raw)

      if (parsed.status === 'absent') {
        return unidentified('no-choice')
      }

      // The person's own saved value is junk: permanent, and the picker is the only remedy.
      if (parsed.status === 'empty' || parsed.status === 'malformed') {
        return unidentified('unreadable')
      }

      try {
        const user = deps.findUserById(parsed.userId)

        if (user === undefined) {
          return unidentified('deleted')
        }

        return identified(user.id.value, user.name)
      } catch (error) {
        // A throw here is not the person's saved value being junk — that is the 'unreadable'
        // arm above. It is the store refusing to answer, or handing back a record that breaks
        // identified()'s invariants: the saved value was fine and a retry can clear the fault.
        // So it gets its own reason, and the error is recorded before the verdict is returned,
        // because a verdict alone cannot say which of those it was.
        //
        // Fail-closed is unchanged by the new reason: the guard downstream bounces on any
        // 'unidentified' verdict, so an identity the app could not confirm still returns the
        // person to SELECT COMMANDER rather than leaving them inside the app holding it.
        console.error(LOG_TAG, { ...formatError(error), userId: parsed.userId })

        return unidentified('lookup-failed')
      }
    },
  }
}

export async function resolveCommander(): Promise<CommanderIdentity> {
  const deps: ResolveCommanderDeps = {
    readUserIdCookie: async () => {
      const cookieStore = await cookies()
      return cookieStore.get(USER_ID_COOKIE_NAME)?.value
    },
    findUserById: createSqliteUserRepository(getDatabase()).findById,
  }

  return createResolveCommander(deps).execute()
}
