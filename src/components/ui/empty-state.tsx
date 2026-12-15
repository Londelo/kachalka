export type EmptyStateBoxTone = 'container' | 'container-low'
export type EmptyStateIconSize = 'sm' | 'lg'
export type EmptyStateIconTone = 'faded' | 'variant'
export type EmptyStateHeadlineFont = 'label-bold' | 'headline-md'
export type EmptyStateSublineFont = 'label-mono' | 'label-bold'
export type EmptyStateTextTone = 'secondary' | 'variant'
export type EmptyStateSublineGap = 'tight' | 'loose'

export interface EmptyStateProps {
  icon: string
  headline: string
  subline?: string
  boxTone?: EmptyStateBoxTone
  iconSize?: EmptyStateIconSize
  iconTone?: EmptyStateIconTone
  headlineFont?: EmptyStateHeadlineFont
  sublineFont?: EmptyStateSublineFont
  textTone?: EmptyStateTextTone
  sublineGap?: EmptyStateSublineGap
  id?: string
}

const boxToneBackground: Record<EmptyStateBoxTone, string> = {
  container: 'bg-surface-container',
  'container-low': 'bg-surface-container-low',
}

const iconSizeClass: Record<EmptyStateIconSize, string> = {
  sm: 'text-[48px]',
  lg: 'text-[64px]',
}

const iconToneClass: Record<EmptyStateIconTone, string> = {
  faded: 'opacity-40 grayscale',
  variant: 'text-on-surface-variant',
}

const headlineFontClass: Record<EmptyStateHeadlineFont, string> = {
  'label-bold': 'font-label-bold text-label-bold',
  'headline-md': 'font-headline-md text-headline-md',
}

const sublineFontClass: Record<EmptyStateSublineFont, string> = {
  'label-mono': 'font-label-mono text-label-mono',
  'label-bold': 'font-label-bold text-label-bold',
}

const textToneClass: Record<EmptyStateTextTone, string> = {
  secondary: 'text-secondary',
  variant: 'text-on-surface-variant',
}

const sublineGapClass: Record<EmptyStateSublineGap, string> = {
  tight: 'mt-1',
  loose: 'mt-2',
}

export default function EmptyState({
  icon,
  headline,
  subline,
  boxTone = 'container',
  iconSize = 'lg',
  iconTone = 'faded',
  headlineFont = 'label-bold',
  sublineFont = 'label-mono',
  textTone = 'secondary',
  sublineGap = 'loose',
  id,
}: EmptyStateProps) {
  return (
    <div
      id={id}
      className={`w-full border-4 border-on-surface ${boxToneBackground[boxTone]} p-8 text-center neo-shadow`}
    >
      <span
        className={`material-symbols-outlined mb-4 block text-center ${iconSizeClass[iconSize]} ${iconToneClass[iconTone]}`}
      >
        {icon}
      </span>
      <p
        className={`${headlineFontClass[headlineFont]} uppercase ${textToneClass[textTone]}`}
      >
        {headline}
      </p>
      {subline && (
        <p
          className={`${sublineGapClass[sublineGap]} ${sublineFontClass[sublineFont]} ${textToneClass[textTone]}`}
        >
          {subline}
        </p>
      )}
    </div>
  )
}