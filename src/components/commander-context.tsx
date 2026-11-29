'use client'

import { createContext, useContext, ReactNode } from 'react'

interface CommanderContextValue {
  userId: number | null
}

const CommanderContext = createContext<CommanderContextValue | null>(null)

export function CommanderProvider({
  userId,
  children,
}: {
  userId: number | null
  children: ReactNode
}) {
  return (
    <CommanderContext.Provider value={{ userId }}>
      {children}
    </CommanderContext.Provider>
  )
}

export function useCommanderId(): number | null {
  const ctx = useContext(CommanderContext)
  if (!ctx) throw new Error('useCommanderId must be used within CommanderProvider')
  return ctx.userId
}
