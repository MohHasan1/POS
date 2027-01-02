'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { useId, useState, useTransition, type FormEvent } from 'react'

import { confirmCashClosingReviewAction } from '@/actions/cash'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cashClosingReviewSchema, type CashBalances } from '@/lib/cash'
import { cashClosingReviewRevision } from '@/lib/cash-closing-review'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, minorToDecimal, signedDecimalToMinor } from '@/lib/money'
import type { CashClosing } from '@/payload-types'

import { CashForTomorrowField } from './CashForTomorrowField'

export function CashClosingReviewDialog({ closing, balances, dictionary, market, money, onClose, onSaved }: {
  closing: CashClosing
  balances: CashBalances
  dictionary: Dictionary
  market: MarketProfile
  money: (amount: number) => string
  onClose: () => void
  onSaved: () => void
}) {
  const copy = dictionary.cashSummary
  const id = useId()
  const [requestId] = useState(() => crypto.randomUUID())
  const [expected, setExpected] = useState(balances)
  const [cash, setCash] = useState('')
  const [bank, setBank] = useState('')
  const [cashForTomorrow, setCashForTomorrow] = useState(() =>
    closing.nextDayCashMinor == null ? '' : minorToDecimal(closing.nextDayCashMinor, market))
  const [error, setError] = useState('')
  const [loading, startTransition] = useTransition()
  const actualCashMinor = decimalToMinor(cash, market)
  const actualBankMinor = signedDecimalToMinor(bank, market)
  const hasDifference = (actualCashMinor !== null && actualCashMinor !== expected.cashMinor) ||
    (actualBankMinor !== null && actualBankMinor !== expected.bankMinor)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextDayCashMinor = cashForTomorrow.trim() ? decimalToMinor(cashForTomorrow, market)
      : closing.nextDayCashMinor == null ? undefined : 0
    const parsed = cashClosingReviewSchema.safeParse({
      businessDate: closing.businessDate, requestId, revision: cashClosingReviewRevision(closing),
      expectedCashMinor: expected.cashMinor, expectedBankMinor: expected.bankMinor,
      actualCashMinor, actualBankMinor, nextDayCashMinor, note: new FormData(event.currentTarget).get('note'),
    })
    if (!parsed.success) {
      setError(copy.closingReviewInvalid)
      return
    }
    setError('')
    startTransition(async () => {
      const result = await confirmCashClosingReviewAction(parsed.data)
      if (result.status === 'saved') {
        notifySuccess(dictionary, 'closingReviewed')
        onSaved()
      } else if (result.status === 'drawerChanged') {
        setExpected(result.balances)
        setCash('')
        setBank('')
        setError(copy.closingErrors.drawerChanged)
      } else setError(result.status === 'invalid' ? copy.closingReviewInvalid : copy.closingErrors[result.status])
    })
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !loading) onClose() }}>
      <DialogContent showCloseButton={false} size="xl">
        <DialogHeader>
          <DialogTitle>{copy.reviewClosing}</DialogTitle>
          <DialogDescription>{copy.closingReviewHelp}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" aria-busy={loading}>
          <fieldset disabled={loading} className="space-y-4">
            {market.taxMode === 'saudiVat' && <p className="text-sm text-muted-foreground">
              {closing.physicalCount ? dictionary.funding.legacyHelp : dictionary.funding.cashHelp}
            </p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {([
                { account: 'cash', title: copy.cashLeftInDrawer, amount: expected.cashMinor, value: cash, onChange: setCash },
                { account: 'bank', title: copy.bankBalanceLeft, amount: expected.bankMinor, value: bank, onChange: setBank },
              ] as const).map(({ account, title, amount, value, onChange }) => (
                <div key={account} className="space-y-1.5">
                  <Label htmlFor={id + account}>{title} · {market.currencyCode}</Label>
                  <Input id={id + account} inputMode="decimal" value={value} required
                    aria-describedby={id + account + 'expected'} onChange={(event) => onChange(event.target.value)} />
                  <p id={id + account + 'expected'} className="text-xs text-muted-foreground">
                    {copy.reviewExpectedBalance} {money(amount)}
                  </p>
                </div>
              ))}
            </div>
            <CashForTomorrowField id={id + 'tomorrow'} dictionary={dictionary} market={market} value={cashForTomorrow}
              onChange={setCashForTomorrow} remainingCash={actualCashMinor ?? 0} />
            <div className="space-y-1.5">
              <Label htmlFor={id + 'note'}>{hasDifference ? dictionary.reason : dictionary.note}</Label>
              <Textarea id={id + 'note'} name="note" maxLength={500} required={hasDifference} rows={2} />
            </div>
          </fieldset>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={loading} onClick={onClose}>{dictionary.cancel}</Button>
            <Button type="submit" variant="success" disabled={loading}>{loading ? dictionary.saving : copy.confirmClosingReview}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
