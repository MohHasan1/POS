import { ChoiceGroup } from '@/components/ui/choice-group'
import type { Dictionary } from '@/lib/localization'

export function FundingChoice({ dictionary, label, value, onChange, required, disabled, help, fixed }: {
  dictionary: Dictionary
  label: string
  value: boolean | null
  onChange: (value: boolean) => void
  required?: boolean
  disabled?: boolean
  help?: string
  fixed?: string
}) {
  const { yes, no } = dictionary.funding
  return (
    <div className="space-y-1.5 sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">
          {label}{required && !fixed && <span aria-hidden="true" className="text-destructive"> *</span>}
        </h3>
        {fixed ? <span className="text-sm font-medium">{no}</span> :
          <ChoiceGroup required={required} label={label} disabled={disabled}
            className="w-full sm:w-52"
            value={value == null ? null : value ? 'yes' : 'no'}
            options={[{ value: 'yes', label: yes }, { value: 'no', label: no }]}
            onChange={(selection) => onChange(selection === 'yes')} />}
      </div>
      {(fixed || help) && <p className="text-xs text-muted-foreground">{fixed || help}</p>}
    </div>
  )
}
