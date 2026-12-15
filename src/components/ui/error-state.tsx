import { ReactNode } from 'react'

export interface ErrorStateProps {
  children: ReactNode
  id?: string
}

export default function ErrorState({ children, id }: ErrorStateProps) {
  return (
    <div
      id={id}
      role="alert"
      className="border-2 border-error bg-error-container p-2 text-sm text-error"
    >
      {children}
    </div>
  )
}