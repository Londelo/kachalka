import { cookies } from 'next/headers'
import { getDatabase } from '@/config/db'
import { createSqliteUserRepository } from '@/features/user/user-repo-impl'
import { parseUserIdCookie, type UserIdCookieVerdict } from '@/features/user/parse-user-id-cookie'
import type { User } from '@/features/user/user-entity'

export type CommanderIdentity =
  | { status: 'identified'; userId: number; name: string }
  | { status: 'unidentified'; reason: 'no-choice' | 'deleted' | 'unreadable' }

export type ResolveCommanderDeps = {
  readUserIdCookie: () => string | undefined | Promise<string | undefined>
  findUserById: (id: number) => User | undefined
}

const USER_ID_COOKIE_NAME = 'kachalka.userId'

export function createResolveCommander(deps: ResolveCommanderDeps) {
  return {
    async execute(): Promise<CommanderIdentity> {
      const raw = await deps.readUserIdCookie()
      const parsed: UserIdCookieVerdict = parseUserIdCookie(raw)

      if (parsed.status === 'absent') {
        return { status: 'unidentified', reason: 'no-choice' }
      }

      if (parsed.status === 'empty' || parsed.status === 'malformed') {
        return { status: 'unidentified', reason: 'unreadable' }
      }

      try {
        const user = deps.findUserById(parsed.userId)

        if (user === undefined) {
          return { status: 'unidentified', reason: 'deleted' }
        }

        return { status: 'identified', userId: user.id.value, name: user.name }
      } catch {
        // A repository failure is reported as 'unreadable' on purpose: the guard
        // downstream bounces on any 'unidentified' verdict, so a database failure
        // fails closed — the person returns to SELECT COMMANDER rather than staying
        // inside the app holding an identity the app could not confirm.
        return { status: 'unidentified', reason: 'unreadable' }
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
