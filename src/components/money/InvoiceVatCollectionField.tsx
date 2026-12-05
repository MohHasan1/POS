'use client'

import { Checkbox } from '@/components/ui/checkbox'
import type { Dictionary } from '@/lib/localization'

export function InvoiceVatCollectionField({ checked, dictionary, onChange }: {
  checked: boolean
  dictionary: Dictionary
  onChange: (includeVat: boolean) => void
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm sm:col-span-2">
      <Checkbox checked={checked} onCheckedChange={(value) => onChange(value === true)} />
      <span>
        <span className="block font-medium">{dictionary.includeVatInAmountToCollect}</span>
        <span className="block text-xs text-muted-foreground">{dictionary.invoiceVatCollectionHelp}</span>
      </span>
    </label>
  )
}
