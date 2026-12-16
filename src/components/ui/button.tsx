import { ReactNode } from 'react'
import { BorderWeight, useBorderWeightClass } from '@/components/border-weight'

export type ButtonVariant = 'action' | 'secondary' | 'icon' | 'icon-destructive' | 'destructive'

export type ButtonSize = 'md' | 'sm'

export interface ButtonProps {
  children: ReactNode
  variant?: ButtonVariant
  size?: ButtonSize
  weight?: BorderWeight
  onClick?: () => void
  type?: 'button' | 'submit'
  disabled?: boolean
  ariaLabel?: string
  ariaDisabled?: boolean
  ariaBusy?: boolean
  id?: string
  className?: string
  dataId?: string
}

const variantClasses: Record<ButtonVariant, string> = {
  action:
    'border-on-surface bg-primary text-on-primary font-label-bold text-label-bold uppercase p-3',
  secondary:
    'border-on-surface bg-surface text-on-surface font-label-bold text-label-bold uppercase px-3 py-2',
  icon: 'border-on-surface bg-background text-on-surface flex shrink-0 items-center justify-center',
  'icon-destructive':
    'border-on-surface bg-error text-on-primary flex shrink-0 items-center justify-center p-1',
  destructive:
    'border-on-surface bg-error text-on-primary font-label-bold text-label-bold uppercase p-3',
}

const iconSizeClasses: Record<ButtonSize, string> = {
  md: 'size-10',
  sm: 'size-8',
}

const isIconVariant = (variant: ButtonVariant): boolean =>
  variant === 'icon' || variant === 'icon-destructive'

export default function Button({
  children,
  variant = 'action',
  size = 'md',
  weight,
  onClick,
  type = 'button',
  disabled = false,
  ariaLabel,
  ariaDisabled,
  ariaBusy,
  id,
  className,
  dataId,
}: ButtonProps) {
  const sizeClass = isIconVariant(variant) ? ` ${iconSizeClasses[size]}` : ''
  const weightClass = useBorderWeightClass(weight)

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-disabled={ariaDisabled}
      aria-busy={ariaBusy}
      id={id}
      data-id={dataId}
      className={`${weightClass} ${variantClasses[variant]}${sizeClass} neo-shadow active-press transition-all disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary${className ? ` ${className}` : ''}`}
    >
      {children}
    </button>
  )
}