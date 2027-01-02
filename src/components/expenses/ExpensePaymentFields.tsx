import { PaymentFundingFields, fundingDraft } from '@/components/cash/PaymentFundingFields'
import { Button } from '@/components/ui/button'
import { ChoiceGroup } from '@/components/ui/choice-group'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { ExpensePaymentMethod, ExpensePaymentStatus } from '@/lib/expense-types'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import type { ExpenseCashLink } from '@/services/cash-report'

import { ExpensePaymentLink, type useQuickExpensePayments } from './ExpensePaymentLink'

export function ExpensePaymentFields({
  dictionary, market, today, status, method, paidAt, total, pending, funding, linked, linkId, matches,
  lookup, quick, onStatusChange, onDateChange, onMethodChange, onFundingChange, onLinkChange,
}: {
  dictionary: Dictionary
  market: MarketProfile
  today: string
  status: ExpensePaymentStatus
  method: ExpensePaymentMethod
  paidAt: string
  total: number
  pending: boolean
  funding: string
  linked?: ExpenseCashLink
  linkId: string
  matches: ExpenseCashLink[]
  lookup: ReturnType<typeof useQuickExpensePayments>
  quick: boolean
  onStatusChange: (value: ExpensePaymentStatus) => void
  onDateChange: (value: string) => void
  onMethodChange: (value: ExpensePaymentMethod) => void
  onFundingChange: (value: string) => void
  onLinkChange: (value: string) => void
}) {
  return (
    <section className="grid gap-3 border-t pt-4 sm:grid-cols-2">
      <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
        <h3 className="text-sm font-medium">{dictionary.funding.payment}</h3>
        <ChoiceGroup label={dictionary.paymentStatus} value={status} disabled={pending} onChange={onStatusChange}
          className="w-full sm:w-52" options={[
            { value: 'paid', label: dictionary.paid }, { value: 'unpaid', label: dictionary.unpaid },
          ]} />
      </div>
      {status === 'paid' && <>
        <div className="space-y-1.5">
          <Label htmlFor="expense-paid-at">{dictionary.paymentDate}</Label>
          <Input id="expense-paid-at" type="date" required value={paidAt} max={today} disabled={pending}
            onChange={(event) => onDateChange(event.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label>{dictionary.paymentMethod}</Label>
          <ChoiceGroup label={dictionary.paymentMethod} value={method} disabled={pending} onChange={onMethodChange}
            options={[
              { value: 'cash', label: dictionary.payrollCash },
              { value: 'bank', label: dictionary.payrollBank },
              { value: 'other', label: dictionary.payrollOther },
            ]} />
        </div>
        {lookup.pending && <p className="text-sm text-muted-foreground sm:col-span-2" role="status">{dictionary.loading}</p>}
        {lookup.error && <div className="flex items-center gap-2 sm:col-span-2" role="alert">
          <p className="text-sm text-destructive">{lookup.error}</p>
          <Button type="button" variant="outline" onClick={lookup.retry}>{dictionary.retryExpensePayments}</Button>
        </div>}
        {matches.length > 0 && <ExpensePaymentLink dictionary={dictionary} payments={matches} value={linkId}
          onChange={onLinkChange} required={quick} />}
        <PaymentFundingFields dictionary={dictionary} market={market} method={method} total={total}
          disabled={pending || !!linked} draft={linked ? fundingDraft(market, linked.amountMinor, linked.registerMinor) : funding}
          onChange={onFundingChange} />
      </>}
    </section>
  )
}
