'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition, type FormEvent } from 'react'

import { addMoneyAmountAction } from '@/actions/money'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { notifySuccess } from '@/components/ui/sonner'
import { Textarea } from '@/components/ui/textarea'
import { toMarketDateInput } from '@/lib/calendar'
import type { CashAccount } from '@/lib/cash'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, formatMoney } from '@/lib/money'
import { isLoan, moneyRecordName } from '@/lib/money-accounts'
import type { MoneyRecordSummary } from '@/lib/money-types'
import { LoanCashField } from './LoanCashField'

export function MoneyAdditionDialog({ view, market, dictionary, today, onClose }: {
  view: MoneyRecordSummary
  market: MarketProfile
  dictionary: Dictionary
  today: string
  onClose: () => void
}) {
  const router = useRouter()
  const copy = dictionary.moneyLedger
  const { account } = view
  const linked = Boolean(account.invoice || account.stockPurchase)
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [amount, setAmount] = useState('')
  const [entryDate, setEntryDate] = useState(today)
  const [description, setDescription] = useState('')
  const [cashAccount, setCashAccount] = useState<CashAccount>()
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const amountMinor = decimalToMinor(amount, market)
  const nextBalance = view.remainingMinor + (amountMinor ?? 0)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!amountMinor) return setError(dictionary.moneyAmountError)
    setError('')
    startTransition(async () => {
      const result = await addMoneyAmountAction({
        accountId: account.id, description, entryDate, amountMinor, idempotencyKey, cashAccount,
      })
      if (!result.ok) return setError(result.error)
      router.refresh()
      notifySuccess(dictionary, 'amountAdded')
      onClose()
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !pending && !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.addAmount}</DialogTitle>
          <DialogDescription className="wrap-anywhere">
            {account.personSnapshot.name} · {moneyRecordName(account, dictionary)} · {account.recordNumber}
            {linked && <span className="mt-2 block text-foreground">
              {copy.linked}
            </span>}
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="addition-description">{copy.description} *</Label>
            <Textarea id="addition-description" required maxLength={500} value={description}
              onChange={(event) => setDescription(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="addition-date">{copy.entryDate} *</Label>
            <Input id="addition-date" required type="date" min={toMarketDateInput(account.recordDate, market)}
              max={today} value={entryDate} onChange={(event) => setEntryDate(event.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="addition-amount">{dictionary.amount} *</Label>
            <Input id="addition-amount" required inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} />
          </div>
          {isLoan(account.kind) && <LoanCashField dictionary={dictionary} account={cashAccount} onChange={setCashAccount} />}
          <p className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 p-3 text-sm sm:col-span-2" aria-live="polite">
            {copy.newBalance} <strong className="tabular-nums">{formatMoney(nextBalance, market)}</strong>
          </p>
          {error && <p className="text-sm text-destructive sm:col-span-2" role="alert">{error}</p>}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="cancel" disabled={pending} onClick={onClose}>{dictionary.cancel}</Button>
            <Button type="submit" variant="add" size="xl" disabled={pending || !description.trim()} aria-busy={pending}>
              {pending ? dictionary.saving : copy.addAmount}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
