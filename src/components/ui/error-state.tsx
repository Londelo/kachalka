import { ReactNode } from 'react'

export interface ErrorStateProps {
  children: ReactNode
  id?: string
  dataId?: string
}

export default function ErrorState({ children, id, dataId }: ErrorStateProps) {
  return (
    <div
      id={id}
      data-id={dataId}
      role="alert"
      className="border-2 border-error bg-error-container p-2 text-sm text-error"
    >
      {children}
    </div>
  )
}