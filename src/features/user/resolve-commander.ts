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

const LOG_TAG = 'kachalka:user:resolveCommander:findUserById'

export function createResolveCommander(deps: ResolveCommanderDeps) {
  return {
    async execute(): Promise<CommanderIdentity> {
      const raw = await deps.readUserIdCookie()
      const parsed: UserIdCookieVerdict = parseUserIdCookie(raw)

      if (parsed.status === 'absent') {
        return unidentified('no-choice')
      }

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
        // Fail-closed is unchanged by the new reason
        console.error(LOG_TAG, { ...formatError(error), userId: parsed.userId })

        return unidentified('lookup-failed')
      }
    },
  }
}
