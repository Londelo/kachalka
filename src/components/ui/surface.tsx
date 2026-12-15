import { ReactNode } from 'react'

export type SurfaceTone = 'base' | 'container' | 'container-low' | 'fixed'

export interface SurfaceProps {
  children: ReactNode
  tone?: SurfaceTone
}

const toneBackground: Record<SurfaceTone, string> = {
  base: 'bg-background',
  container: 'bg-surface-container',
  'container-low': 'bg-surface-container-low',
  fixed: 'bg-tertiary-fixed',
}

export default function Surface({ children, tone = 'base' }: SurfaceProps) {
  return (
    <div className={`border-4 border-on-surface ${toneBackground[tone]}`}>{children}</div>
  )
}