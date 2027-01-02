import { useRouter } from 'next/navigation'
import { useState, useTransition, type FormEvent } from 'react'

import { updateMoneyEntryAction } from '@/actions/money'
import { ProfitChoice } from '@/components/cash/ProfitChoice'
import { eligibleExpense } from '@/lib/payment-profit'
import { isLoan } from '@/lib/money-accounts'
import { fundingDraft, PaymentFundingFields, registerAmount } from '@/components/cash/PaymentFundingFields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { notifySuccess } from '@/components/ui/sonner'
import { Textarea } from '@/components/ui/textarea'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, minorToDecimal } from '@/lib/money'
import { maxMoneyMinor, moneyEntryDetails } from '@/lib/money-ledger'
import type { EditableMoneyRow, MoneyAccountView } from '@/lib/money-types'

export function MoneyEntryEditDialog({ view, row, number, dictionary, market, money, onClose }: {
  view: MoneyAccountView
  row: EditableMoneyRow
  number: number
  dictionary: Dictionary
  market: MarketProfile
  money: (value: number) => string
  onClose: () => void
}) {
  const router = useRouter()
  const { account, remainingMinor } = view
  const copy = dictionary.moneyLedger
  const current = moneyEntryDetails(row, account)
  const [amount, setAmount] = useState(() => minorToDecimal(current.amountMinor, market))
  const canExclude = row.kind === 'payment' && account.direction === 'weOwe' && row.amountLock !== 'expense'
  const initialFunding = row.kind === 'payment'
    ? fundingDraft(market, row.payment.amountMinor, row.payment.registerMinor, row.payment.excludeFromCash) : 'register'
  const [funding, setFunding] = useState(initialFunding)
  const [affectsProfit, setAffectsProfit] = useState(row.kind === 'payment' && !!row.payment.affectsProfit)
  const [description, setDescription] = useState(current.description)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState('')
  const amountMinor = decimalToMinor(amount, market)
  const registerMinor = row.kind === 'payment' ? registerAmount(funding, row.payment.paymentMethod, amountMinor ?? 0, market) : 0
  const changed = (row.kind === 'payment' && affectsProfit !== !!row.payment.affectsProfit) || funding !== initialFunding || amountMinor !== current.amountMinor || description.trim() !== current.description
  const difference = (amountMinor ?? current.amountMinor) - current.amountMinor
  const nextBalance = remainingMinor + (row.kind === 'payment' ? -difference : difference)
  const invalid = (canExclude && registerMinor === null) || !amountMinor || amountMinor > maxMoneyMinor || nextBalance < 0 ||
    (row.kind !== 'payment' && view.totalAddedMinor + difference > maxMoneyMinor)
  let eligible = 0
  if (canExclude && row.kind === 'payment' && !invalid && amountMinor) {
    try {
      eligible = eligibleExpense(account, view.additions, view.payments, { ...row.payment, amountMinor })
    } catch {
      eligible = 0
    }
  }
  const needsDescription = row.kind === 'addition' && !row.addition.stockPurchase
  const canSave = changed && !invalid && !pending && (!needsDescription || !!description.trim())
  const label = row.kind === 'opening' ? copy.opening : row.kind === 'payment' ? copy.paymentAmount : copy.added

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave || !amountMinor) return
    setError('')
    startTransition(async () => {
      const result = await updateMoneyEntryAction({
        affectsProfit: canExclude ? affectsProfit && eligible > 0 : undefined,
        registerMinor: canExclude && funding !== 'pending' && (funding !== initialFunding || amountMinor !== current.amountMinor) ? registerMinor ?? undefined : undefined,
        accountId: account.id, id: row.id, kind: row.kind, expectedUpdatedAt: current.updatedAt, amountMinor, description,
      })
      if (!result.ok) return setError(result.error)
      notifySuccess(dictionary, 'moneyEntryUpdated')
      onClose()
      router.refresh()
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !pending && !open && onClose()}>
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>{copy.editEntry} · #{number}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{account.personSnapshot.name} · {account.recordNumber}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <Label className="grid gap-1.5">
            {copy.description}{needsDescription && ' *'}
            <Textarea required={needsDescription} maxLength={500} value={description} disabled={pending}
              onChange={(event) => { setDescription(event.target.value); setError('') }} />
          </Label>
          <div className="space-y-1.5">
            <Label htmlFor="entry-amount">{label}</Label>
            <Input id="entry-amount" inputMode="decimal" required disabled={pending} readOnly={!!current.amountLock}
              aria-invalid={invalid} value={amount} onChange={(event) => { setAmount(event.target.value); setError('') }} />
            {current.amountLock && <p className="text-sm text-muted-foreground">{copy.amountLocks[current.amountLock]}</p>}
            {invalid && <p role="alert" className="text-sm text-destructive">{copy.invalidEditAmount}</p>}
          </div>
          <p className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/50 p-3 text-sm" aria-live="polite">
            {copy.newBalance} <strong className="tabular-nums">{invalid ? '—' : money(nextBalance)}</strong>
          </p>
          {row.kind === 'payment' && account.direction === 'weOwe' && <ProfitChoice dictionary={dictionary}
            disabled={pending} onChange={setAffectsProfit} value={affectsProfit}
            fixed={row.amountLock === 'expense' ? dictionary.funding.linked : isLoan(account.kind)
              ? dictionary.funding.loan : eligible === 0 ? dictionary.funding.stockCost : undefined}
            help={dictionary.funding.eligible + ' ' + money(eligible)} />}
          {canExclude && row.kind === 'payment' && <PaymentFundingFields dictionary={dictionary} market={market}
            method={row.payment.paymentMethod} total={amountMinor ?? 0} draft={funding} onChange={setFunding} disabled={pending} />}
          {row.kind === 'payment' && row.payment.paymentGroupId && <p className="text-sm text-muted-foreground">{copy.splitEditHelp}</p>}
          {row.kind === 'payment' && row.payment.receiptVoucher && changed && <p className="text-sm text-muted-foreground">
            {copy.replaceReceipt}
          </p>}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={pending} onClick={onClose}>{dictionary.cancel}</Button>
            <Button type="submit" variant="success" disabled={!canSave}>{pending ? dictionary.saving : dictionary.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
