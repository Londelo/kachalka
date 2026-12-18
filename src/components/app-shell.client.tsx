'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import Header from '@/components/header'
import SideDrawer from '@/components/side-drawer'
import type { ReactNode } from 'react'

interface AppShellProps {
  children: ReactNode
  commanderName?: string | null
}

export default function AppShell({ children, commanderName = null }: AppShellProps) {
  const pathname = usePathname()
  const isSelectUser = pathname === '/'
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const onMenuToggle = () => setIsDrawerOpen((prev) => !prev)

  useEffect(() => {
    if (isSelectUser) setIsDrawerOpen(false)
  }, [isSelectUser])

  return (
    <>
      <Header onMenuToggle={onMenuToggle} commanderName={commanderName} />
      {children}
      {!isSelectUser && (
        <SideDrawer isOpen={isDrawerOpen} onClose={() => setIsDrawerOpen(false)} />
      )}
    </>
  )
}