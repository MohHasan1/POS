import { Checkbox } from '@/components/ui/checkbox'
import { ChoiceGroup } from '@/components/ui/choice-group'
import type { CashAccount } from '@/lib/cash'
import type { Dictionary } from '@/lib/localization'

export function CashAccountSelector({ dictionary, value, onChange, bankPending, onBankPending, disabled, required }: {
  dictionary: Dictionary
  value: CashAccount | null
  required?: boolean
  onChange: (account: CashAccount) => void
  bankPending?: boolean
  onBankPending?: (pending: boolean) => void
  disabled?: boolean
}) {
  return (
    <fieldset disabled={disabled} className="space-y-1.5">
      <legend className="mb-1 text-sm font-medium">{dictionary.paymentMethod}
        {required && <span className="text-destructive" aria-hidden="true"> *</span>}
      </legend>
      <ChoiceGroup label={dictionary.paymentMethod} value={value} onChange={onChange} disabled={disabled} required={required}
        options={[
          { value: 'cash', label: dictionary.payment_cash },
          { value: 'bank', label: dictionary.payrollBank },
        ]} />
      {value === 'bank' && onBankPending && (
        <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={bankPending} onCheckedChange={(checked) => onBankPending(checked === true)} />
          <span>
            {dictionary.cashSummary.bankPending}
            <span className="block text-xs text-muted-foreground">{dictionary.cashSummary.bankPendingHelp}</span>
          </span>
        </label>
      )}
    </fieldset>
  )
}
