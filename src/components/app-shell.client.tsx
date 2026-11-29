'use client'

import { useState } from 'react'
import Header from '@/components/header'
import SideDrawer from '@/components/side-drawer'
import type { ReactNode } from 'react'

interface AppShellProps {
  children: ReactNode
  commanderName?: string | null
}

export default function AppShell({ children, commanderName = null }: AppShellProps) {
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const onMenuToggle = () => setIsDrawerOpen((prev) => !prev)

  return (
    <>
      <Header onMenuToggle={onMenuToggle} commanderName={commanderName} />
      {children}
      <SideDrawer isOpen={isDrawerOpen} onClose={() => setIsDrawerOpen(false)} />
    </>
  )
}
