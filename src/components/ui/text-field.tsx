export interface TextFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  ariaLabel: string
  placeholder?: string
  inputMode?: 'decimal' | 'numeric' | 'text'
  disabled?: boolean
  invalid?: boolean
  errorId?: string
  id?: string
  autoFocus?: boolean
}

export default function TextField({
  label,
  value,
  onChange,
  ariaLabel,
  placeholder,
  inputMode,
  disabled = false,
  invalid = false,
  errorId,
  id,
  autoFocus = false,
}: TextFieldProps) {
  return (
    <div
      id={id}
      className="flex flex-1 flex-row items-center gap-2 border-4 border-on-surface bg-background neo-shadow focus-within:[box-shadow:none] p-2"
    >
      <span className="font-label-mono text-label-mono text-secondary">{label}</span>
      <input
        type="text"
        inputMode={inputMode}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={ariaLabel}
        autoFocus={autoFocus}
        {...(invalid ? { 'aria-invalid': 'true' as const } : {})}
        {...(errorId ? { 'aria-describedby': errorId } : {})}
        className="w-full bg-transparent appearance-none [-moz-appearance:textfield] [-webkit-appearance:none] font-body-md text-body-md text-on-surface outline-none"
      />
    </div>
  )
}