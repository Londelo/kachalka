import { ReactNode } from 'react'

export interface BadgeProps {
  children: ReactNode
  id?: string
}

export default function Badge({ children, id }: BadgeProps) {
  return (
    <div
      id={id}
      className="inline-block border-4 border-on-surface bg-primary px-2 py-0.5 neo-shadow"
    >
      <span className="font-label-bold text-label-bold uppercase text-on-primary">{children}</span>
    </div>
  )
}