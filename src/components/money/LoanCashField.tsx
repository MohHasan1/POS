import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { CashAccount } from '@/lib/cash'
import type { Dictionary } from '@/lib/localization'

export function LoanCashField({ dictionary, account, onChange }: {
  dictionary: Dictionary
  account?: CashAccount
  onChange: (account?: CashAccount) => void
}) {
  const copy = dictionary.moneyLedger
  return (
    <div className="space-y-1.5 sm:col-span-2">
      <Label htmlFor="loan-account">{copy.cashAccount}</Label>
      <Select value={account ?? 'balanceOnly'} onValueChange={(value) =>
        onChange(value === 'cash' || value === 'bank' ? value : undefined)}>
        <SelectTrigger id="loan-account" className="w-full">
          <SelectValue>{copy[account ?? 'balanceOnly']}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="balanceOnly">{copy.balanceOnly}</SelectItem>
          <SelectItem value="cash">{copy.cash}</SelectItem>
          <SelectItem value="bank">{copy.bank}</SelectItem>
        </SelectContent>
      </Select>
      <p className="text-xs text-muted-foreground">{copy.loanHelp}</p>
    </div>
  )
}
