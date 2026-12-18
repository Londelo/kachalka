'use client'

import { ReactNode } from 'react'
import { InsideSurfaceProvider } from '@/components/border-weight'

export interface ModalProps {
  open: boolean
  onClose: () => void
  label?: string
  children: ReactNode
  closeOnBackdrop?: boolean
  panelClassName?: string
  id?: string
  panelId?: string
}

export default function Modal({
  open,
  onClose,
  label,
  children,
  closeOnBackdrop = true,
  panelClassName,
  id,
  panelId,
}: ModalProps) {
  if (!open) return null

  return (
    <div
      id={id}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50"
      role={label !== undefined ? 'dialog' : undefined}
      aria-modal={label !== undefined ? true : undefined}
      aria-label={label}
      onClickCapture={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        id={panelId}
        tabIndex={-1}
        className={`w-full border-4 border-on-surface bg-background p-6 neo-shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${panelClassName ?? ''}`}
      >
        <InsideSurfaceProvider>{children}</InsideSurfaceProvider>
      </div>
    </div>
  )
}