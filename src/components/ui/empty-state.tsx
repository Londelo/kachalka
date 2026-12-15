export interface EmptyStateProps {
  icon: string
  headline: string
  subline?: string
  id?: string
}

export default function EmptyState({ icon, headline, subline, id }: EmptyStateProps) {
  return (
    <div
      id={id}
      className="w-full border-4 border-on-surface bg-surface-container p-8 text-center neo-shadow"
    >
      <span className="material-symbols-outlined mb-4 block text-center text-[64px] opacity-40 grayscale">
        {icon}
      </span>
      <p className="font-label-bold text-label-bold uppercase text-secondary">{headline}</p>
      {subline && (
        <p className="mt-2 font-label-mono text-label-mono text-secondary">{subline}</p>
      )}
    </div>
  )
}