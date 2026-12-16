'use client'

import { createContext, useContext, ReactNode } from 'react'

export type BorderWeight = 'surface' | 'nested'

const InsideSurfaceContext = createContext(false)

const weightClasses: Record<BorderWeight, string> = {
  surface: 'border-4',
  nested: 'border-2',
}

export function useBorderWeightClass(weight?: BorderWeight): string {
  const insideSurface = useContext(InsideSurfaceContext)
  return weightClasses[weight ?? (insideSurface ? 'nested' : 'surface')]
}

export function InsideSurfaceProvider({ children }: { children: ReactNode }) {
  return <InsideSurfaceContext.Provider value={true}>{children}</InsideSurfaceContext.Provider>
}