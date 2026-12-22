'use client'

import { toast } from '@/components/ui/sonner'
import { type FormEvent, useState, useTransition } from 'react'

import { updateReceivedMoneyPaymentAmountAction } from '@/actions/money'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, minorToDecimal } from '@/lib/money'
import type { MoneyPayment } from '@/payload-types'

export function MoneyPaymentAmountDialog({ payment, remainingMinor, market, dictionary, money, onClose, onSaved }: {
  payment: MoneyPayment
  remainingMinor: number
  market: MarketProfile
  dictionary: Dictionary
  money: (value: number) => string
  onClose: () => void
  onSaved: () => void
}) {
  const [amount, setAmount] = useState(() => minorToDecimal(payment.amountMinor, market))
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const amountMinor = decimalToMinor(amount, market)
  const available = remainingMinor + payment.amountMinor

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!amountMinor || amountMinor > available) return setError(dictionary.moneyAmountError)
    setError('')
    startTransition(async () => {
      const result = await updateReceivedMoneyPaymentAmountAction({
        paymentId: payment.id, expectedAmountMinor: payment.amountMinor, amountMinor,
      })
      if (result.ok) {
        toast.success(dictionary.saved)
        onSaved()
      } else setError(result.error)
    })
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{dictionary.editPaymentAmount}</DialogTitle>
          <DialogDescription>{payment.personSnapshot.name} · {dictionary.amountPaid} {money(payment.amountMinor)}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div className="space-y-1.5">
            <Label htmlFor="corrected-payment-amount">{dictionary.correctedPaymentAmount}</Label>
            <Input id="corrected-payment-amount" inputMode="decimal" required disabled={pending} value={amount}
              onChange={(event) => setAmount(event.target.value)} />
            <p className="text-sm text-muted-foreground">{dictionary.amountRemaining} {money(Math.max(0, available - (amountMinor ?? payment.amountMinor)))}</p>
          </div>
          {payment.receiptVoucher && <p className="text-sm text-muted-foreground">{dictionary.replaceReceiptOnAmountEdit}</p>}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={pending} onClick={onClose}>{dictionary.cancel}</Button>
            <Button type="submit" variant="success" disabled={pending || amountMinor === payment.amountMinor}>
              {pending ? dictionary.saving : dictionary.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
