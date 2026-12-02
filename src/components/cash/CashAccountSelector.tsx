import { Check } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import type { CashAccount } from '@/lib/cash'
import type { Dictionary } from '@/lib/localization'

export function CashAccountSelector({ dictionary, value, onChange, bankPending, onBankPending, disabled }: {
  dictionary: Dictionary
  value: CashAccount
  onChange: (account: CashAccount) => void
  bankPending?: boolean
  onBankPending?: (pending: boolean) => void
  disabled?: boolean
}) {
  return (
    <fieldset disabled={disabled} className="space-y-1.5">
      <legend className="mb-1 text-sm font-medium">{dictionary.paymentMethod}</legend>
      <div className="flex gap-2">
        {(['cash', 'bank'] as const).map((account) => (
          <Button
            key={account}
            type="button"
            variant={value === account ? 'default' : 'outline'}
            aria-pressed={account === value}
            onClick={() => onChange(account)}
          >
            <Check aria-hidden="true" className={value === account ? undefined : 'invisible'} />
            {account === 'cash' ? dictionary.payment_cash : dictionary.payrollBank}
          </Button>
        ))}
      </div>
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
