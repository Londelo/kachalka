import { useBorderWeightClass } from '@/components/border-weight'

export interface SelectFieldOption {
  value: string
  label: string
}

export interface SelectFieldProps {
  value: string
  onChange: (value: string) => void
  options: SelectFieldOption[]
  placeholder?: string
  placeholderDisabled?: boolean
  ariaLabel?: string
  disabled?: boolean
  id?: string
}

export default function SelectField({
  value,
  onChange,
  options,
  placeholder,
  placeholderDisabled = false,
  ariaLabel,
  disabled = false,
  id,
}: SelectFieldProps) {
  const weightClass = useBorderWeightClass()

  return (
    <div id={id} className="relative w-full">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        aria-label={ariaLabel}
        className={`w-full appearance-none ${weightClass} border-on-surface bg-background py-3 pl-4 pr-12 font-label-bold text-label-bold uppercase text-on-surface neo-shadow active-press transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}
      >
        {placeholder !== undefined && (
          <option value="" disabled={placeholderDisabled}>
            {placeholder}
          </option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none">
        <span className="material-symbols-outlined">expand_more</span>
      </div>
    </div>
  )
}