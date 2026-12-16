import { ReactNode } from 'react'
import { InsideSurfaceProvider } from '@/components/border-weight'

export type SurfaceTone = 'base' | 'container' | 'container-low' | 'fixed'

export interface SurfaceProps {
  children: ReactNode
  tone?: SurfaceTone
  className?: string
  dataId?: string
}

const toneBackground: Record<SurfaceTone, string> = {
  base: 'bg-background',
  container: 'bg-surface-container',
  'container-low': 'bg-surface-container-low',
  fixed: 'bg-tertiary-fixed',
}

export default function Surface({ children, tone = 'base', className, dataId }: SurfaceProps) {
  return (
    <div
      data-id={dataId}
      className={`border-4 border-on-surface ${toneBackground[tone]}${className ? ` ${className}` : ''}`}
    >
      <InsideSurfaceProvider>{children}</InsideSurfaceProvider>
    </div>
  )
}