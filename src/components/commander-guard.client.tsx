'use client'

import { useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import type { ReactNode } from 'react'
import { resolveCommander } from '@/features/user/user-server-actions'
import {
  isUnidentified,
  unidentified,
  type CommanderIdentity,
} from '@/features/user/commander-identity'

interface CommanderGuardProps {
  identity: CommanderIdentity
  children: ReactNode
}

type VerdictForPath = { path: string; verdict: CommanderIdentity }

export default function CommanderGuard({ identity, children }: CommanderGuardProps) {
  const router = useRouter()
  const pathname = usePathname()
  const isSelectCommander = pathname === '/'
  const [resolved, setResolved] = useState<VerdictForPath>({ path: pathname, verdict: identity })
  const [prevIdentity, setPrevIdentity] = useState<CommanderIdentity>(identity)
  const readPathRef = useRef(pathname)

  // The prop is a snapshot of one server render, and Next keeps this component mounted across a
  // client-side transition. Whenever the layout does re-run it hands down a newer snapshot, and a
  // newer server render outranks any read made from the client — so adopt it during render, never
  // in an effect: a bounce decided in an effect paints one frame of content the server has
  // already said this person may not see.
  if (identity !== prevIdentity) {
    setPrevIdentity(identity)
    setResolved({ path: pathname, verdict: identity })
  }

  // The verdict the bounce is decided from is re-derived on every navigation rather than carried
  // across one: `pathname` is reactive and the prop is not, so the guard was matching a live value
  // against a dead one and could not fire on drawer travel, the app's own navigation. The read is
  // keyed off the path rather than run on mount because at mount the prop already is the layout's
  // fresh answer. Nothing cancels an in-flight read: it depends on the cookie alone, never on the
  // path that triggered it, so two reads in flight agree by construction.
  useEffect(() => {
    if (readPathRef.current === pathname || pathname === '/') {
      return
    }
    readPathRef.current = pathname

    resolveCommander().then(
      (live) => setResolved({ path: pathname, verdict: live }),
      // Fail closed: a read that would not answer is no grounds for leaving someone inside the
      // app holding an identity the app could not confirm.
      () => setResolved({ path: pathname, verdict: unidentified('lookup-failed') }),
    )
  }, [pathname])

  // A verdict only ever condemns the navigation it was derived for. Without the path comparison a
  // verdict left over from the picker bounces a person straight back to it the instant they choose
  // a commander, because the read for the route they just pushed has not landed yet.
  const mustBounce =
    resolved.path === pathname &&
    isUnidentified(resolved.verdict) &&
    !isSelectCommander

  // `pathname` is a dependency because the verdict can already be a bounce when a fresh navigation
  // lands: the drawer's own <Link> transition wins the race against the replace issued for the
  // previous route, and without re-issuing it the person is left on an app route with its content
  // suppressed and no picker to choose from.
  useEffect(() => {
    if (mustBounce) {
      router.replace('/')
    }
  }, [mustBounce, pathname, router])

  if (mustBounce) {
    return null
  }

  return <>{children}</>
}
