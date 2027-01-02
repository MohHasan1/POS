'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState, useTransition } from 'react'

import { createMoneyPaymentAction, createSplitPaymentAction } from '@/actions/money'
import { ProfitChoice } from '@/components/cash/ProfitChoice'
import { dateInputToISOString } from '@/lib/calendar'
import { previewPaymentExpense } from '@/lib/payment-profit'
import { isLoan } from '@/lib/money-accounts'
import { PaymentFundingFields, registerAmount } from '@/components/cash/PaymentFundingFields'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import type { MoneyRecordSummary } from '@/lib/money-types'
import type { MoneyPerson } from '@/payload-types'
import { allocatePayment, oldestFirst } from '@/lib/money-allocations'
import { moneyRecordName } from '@/lib/money-accounts'
import { decimalToMinor, formatMoney, minorToDecimal } from '@/lib/money'
import { createPaymentMethodDraft, PaymentMethodFields } from './PaymentMethodFields'
import { PaymentAllocations, type AllocationDraft } from './PaymentAllocations'

export function MoneyPaymentDialog({
  dictionary,
  market,
  onClose,
  today,
  records,
  person,
}: {
  dictionary: Dictionary
  market: MarketProfile
  onClose: () => void
  today: string
  records: MoneyRecordSummary[]
  person?: MoneyPerson
}) {
  const router = useRouter()
  const [amount, setAmount] = useState('')
  const [draft, setDraft] = useState<AllocationDraft>({})
  const [paymentDate, setPaymentDate] = useState(today)
  const [payment, setPayment] = useState(() => createPaymentMethodDraft(today))
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const [funding, setFunding] = useState('register')
  const [affectsProfit, setAffectsProfit] = useState<boolean | null>(null)
  const [createVoucher, setCreateVoucher] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const copy = dictionary.moneyLedger
  const ordered = oldestFirst(records)
  const [view] = ordered
  const direction = view.account.direction
  const split = Boolean(person)
  const amountMinor = decimalToMinor(amount, market) ?? 0
  const totalRemaining = ordered.reduce((sum, record) => sum + record.remainingMinor, 0)
  const manual = Object.fromEntries(Object.entries(draft).filter(([, value]) => value !== undefined)
    .map(([id, value]) => [id, value === null || value === '' ? 0 : decimalToMinor(value!, market)]))
  const allocations = allocatePayment(ordered, amountMinor, manual)
  const selected = allocations.filter(({ amountMinor }) => amountMinor > 0)
  const cashAndBankOnly = ordered.some(({ account, hasStockPurchases }) => (account.stockPurchase || hasStockPurchases) && draft[account.id] !== null)

  const eligible = direction === 'weOwe' && paymentDate
    ? ordered.reduce<number | null>((total, record, index) => {
        const share = previewPaymentExpense(record, allocations[index].amountMinor, dateInputToISOString(paymentDate, market))
        return share == null || total == null ? null : total + share
      }, 0)
    : null
  const fixed = amountMinor > 0 && eligible === 0
    ? ordered.every(({ account }) => isLoan(account.kind)) ? dictionary.funding.loan : dictionary.funding.stockCost
    : undefined

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const registerMinor = registerAmount(funding, payment.paymentMethod, amountMinor, market)
    if (direction === 'weOwe' && registerMinor === null) return setError(dictionary.funding.invalidSplit)
    if (!amountMinor || amountMinor > totalRemaining) return setError(dictionary.moneyAmountError)
    if (split && (selected.length < 2 || allocations.some(({ valid }) => !valid) ||
      selected.reduce((sum, row) => sum + row.amountMinor, 0) !== amountMinor)) return setError(copy.splitError)
    if (direction === 'weOwe' && eligible === null) return setError(dictionary.moneyAmountError)
    if (direction === 'weOwe' && !fixed && affectsProfit === null) return setError(dictionary.funding.chooseProfit)
    setError('')
    startTransition(async () => {
      const details = {
        amountMinor,
        affectsProfit: direction === 'weOwe' ? !fixed && affectsProfit === true : undefined,
        expectedEligibleMinor: direction === 'weOwe' ? eligible ?? undefined : undefined,
        bankName: payment.bankName || undefined,
        chequeDate: payment.paymentMethod === 'cheque' ? payment.chequeDate : undefined,
        chequeNumber: payment.chequeNumber || undefined,
        createReceiptVoucher: view.account.direction === 'owedToUs' && createVoucher,
        idempotencyKey,
        note: note || undefined,
        otherDescription: payment.otherDescription || undefined,
        otherReference: payment.otherReference || undefined,
        registerMinor: direction === 'weOwe' ? registerMinor ?? undefined : undefined,
        paymentDate,
        paymentMethod: payment.paymentMethod,
        reference: reference || undefined,
        transactionReference: payment.transactionReference || undefined,
        transferDate: payment.paymentMethod === 'bank_transfer' ? payment.transferDate : undefined,
      }
      const result = person
        ? await createSplitPaymentAction({
            ...details, direction, personId: person.id,
            allocations: selected.map(({ accountId, amountMinor }) => ({ accountId, amountMinor })),
          })
        : await createMoneyPaymentAction({ ...details, accountId: view.account.id })
      if (!result.ok) return setError(result.error)
      notifySuccess(dictionary, 'paymentRecorded')
      onClose()
      router.refresh()
    })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>{split ? (direction === 'weOwe' ? copy.split : copy.splitReceived) : dictionary.recordPayment}</DialogTitle>
          <DialogDescription>
            {person?.name ?? view.account.personSnapshot.name}
            {!split && ` · ${moneyRecordName(view.account, dictionary)} · ${view.account.recordNumber}`}
            <span className="mt-1 block">{dictionary.amountRemaining} {formatMoney(totalRemaining, market)}</span>
            {split && <span className="mt-1 block">{copy.splitHelp}</span>}
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          <div className="space-y-1.5">
            <Label htmlFor="payment-amount">{copy.paymentAmount} *</Label>
            <div className="flex flex-wrap gap-2">
              <Input id="payment-amount" className="min-w-24 flex-1" inputMode="decimal" required value={amount} onChange={(event) => setAmount(event.target.value)} />
              {!split && <Button type="button" variant="outline" onClick={() => setAmount(minorToDecimal(totalRemaining, market))}>
                {dictionary.payFullAmount}
              </Button>}
            </div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="payment-date">{dictionary.paymentDate} *</Label><Input id="payment-date" type="date" required max={today} value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} /></div>
          {split ? <PaymentAllocations dictionary={dictionary} market={market} records={ordered} allocations={allocations}
            draft={draft} onChange={setDraft} total={amountMinor} /> :
            <p className="text-sm sm:col-span-2" aria-live="polite">
              {copy.newBalance} <strong className="tabular-nums">{amountMinor <= totalRemaining ? formatMoney(totalRemaining - amountMinor, market) : '—'}</strong>
            </p>}
          {direction === 'weOwe' && <ProfitChoice dictionary={dictionary} value={affectsProfit}
            onChange={setAffectsProfit} fixed={fixed} disabled={pending}
            help={eligible != null && eligible > 0 && eligible < amountMinor
              ? dictionary.funding.eligible + ' ' + formatMoney(eligible, market) + ' · ' + dictionary.funding.paymentProfitHelp
              : dictionary.funding.paymentProfitHelp} />}
          <PaymentMethodFields dictionary={dictionary} idPrefix="payment" today={today} value={payment} onChange={setPayment}
            cashAndBankOnly={cashAndBankOnly} />
          {direction === 'weOwe' && <PaymentFundingFields dictionary={dictionary} market={market}
            method={payment.paymentMethod} total={amountMinor} draft={funding} onChange={setFunding} disabled={pending} />}
          <div className="space-y-1.5"><Label htmlFor="payment-reference">{dictionary.reference}</Label><Input id="payment-reference" maxLength={120} value={reference} onChange={(event) => setReference(event.target.value)} /></div>
          <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="payment-note">{dictionary.note}</Label><Textarea id="payment-note" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} /></div>

          {direction === 'owedToUs' && <Label className="flex items-center gap-2 sm:col-span-2"><Checkbox checked={createVoucher} onCheckedChange={(checked) => setCreateVoucher(checked === true)} /><span className="text-sm">{split ? copy.voucherEach : dictionary.createIssuedVoucher}</span></Label>}
          {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive sm:col-span-2" role="alert">{error}</p>}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="cancel" onClick={onClose}>{dictionary.cancel}</Button>
            <Button type="submit" variant="add" size="xl" aria-busy={pending} disabled={pending}>
              {pending ? dictionary.saving : dictionary.recordPayment}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
