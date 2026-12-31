import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'

export function CountInMoneyOut({ dictionary, value, onChange, split, disabled }: {
  dictionary: Dictionary
  value: boolean
  onChange: (value: boolean) => void
  split?: boolean
  disabled?: boolean
}) {
  const copy = dictionary.purchaseDetails
  return (
    <Label className="flex items-start gap-2.5 sm:col-span-2">
      <Checkbox checked={value} disabled={disabled} onCheckedChange={(checked) => onChange(checked === true)} />
      <span>
        {copy.countInMoneyOut}
        <span className="mt-1 block text-xs font-normal text-muted-foreground">
          {copy.excludeHint} {split && copy.splitHint}
        </span>
      </span>
    </Label>
  )
}
