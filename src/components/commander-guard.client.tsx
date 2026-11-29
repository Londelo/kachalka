'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import type { ReactNode } from 'react'
import type { CommanderIdentity } from '@/features/user/commander-identity'

interface CommanderGuardProps {
  identity: CommanderIdentity
  children: ReactNode
}

export default function CommanderGuard({ identity, children }: CommanderGuardProps) {
  const router = useRouter()
  const pathname = usePathname()
  const isSelectCommander = pathname === '/'
  const mustBounce = identity.status === 'unidentified' && !isSelectCommander

  useEffect(() => {
    if (mustBounce) {
      router.replace('/')
    }
  }, [mustBounce, router])

  if (mustBounce) {
    return null
  }

  return <>{children}</>
}
