import Button from '@/components/ui/button'
import TextField from '@/components/ui/text-field'

export type SetRowField = 'count' | 'weight' | 'reps'

export interface SetRowProps {
  editable: boolean
  values: Record<SetRowField, string>
  onFieldChange?: (field: SetRowField, value: string) => void
  onRemove?: () => void
  invalidFields?: SetRowField[]
  errorId?: string
  exerciseName: string
  id?: string
  dataId?: string
  rowRole?: 'row'
  cellRole?: 'cell'
  fieldDataIds?: Partial<Record<SetRowField, string>>
  removeDataId?: string
  removeAriaLabel?: string
}

interface SetRowFieldMeta {
  field: SetRowField
  label: string
  ariaLabel: (exerciseName: string) => string
}

const FIELDS: SetRowFieldMeta[] = [
  { field: 'count', label: 'SET:', ariaLabel: (exerciseName) => `Set count for ${exerciseName}` },
  {
    field: 'weight',
    label: 'LB:',
    ariaLabel: (exerciseName) => `Weight in pounds for ${exerciseName}`,
  },
  { field: 'reps', label: 'REPS:', ariaLabel: (exerciseName) => `Reps for ${exerciseName}` },
]

export default function SetRow({
  editable,
  values,
  onFieldChange,
  onRemove,
  invalidFields = [],
  errorId,
  exerciseName,
  id,
  dataId,
  rowRole,
  cellRole,
  fieldDataIds,
  removeDataId,
  removeAriaLabel,
}: SetRowProps) {
  return (
    <div id={id} data-id={dataId} role={rowRole} className="flex flex-wrap items-center gap-3">
      {FIELDS.map(({ field, label, ariaLabel }) =>
        editable ? (
          <TextField
            key={field}
            label={label}
            value={values[field]}
            onChange={(value) => onFieldChange?.(field, value)}
            ariaLabel={ariaLabel(exerciseName)}
            placeholder="0"
            inputMode="decimal"
            invalid={invalidFields.includes(field)}
            errorId={invalidFields.includes(field) ? errorId : undefined}
            dataId={fieldDataIds?.[field]}
          />
        ) : (
          <div
            key={field}
            role={cellRole}
            data-id={fieldDataIds?.[field]}
            className="flex min-w-[80px] flex-1 items-center border-b-4 border-primary pb-2 pt-1"
          >
            <span className="font-label-mono text-label-mono text-secondary">{label}</span>
            <span className="font-body-md text-body-md text-on-surface">{values[field]}</span>
          </div>
        ),
      )}

      {editable && onRemove && (
        <Button
          variant="icon-destructive"
          size="sm"
          onClick={onRemove}
          ariaLabel={removeAriaLabel ?? `Remove set for ${exerciseName}`}
          dataId={removeDataId}
        >
          <span className="material-symbols-outlined text-[14px]">delete</span>
        </Button>
      )}
    </div>
  )
}