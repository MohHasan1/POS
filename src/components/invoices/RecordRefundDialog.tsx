'use client'

import { toast } from '@/components/ui/sonner'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type FormEvent } from 'react'

import { recordInvoiceRefundAction } from '@/actions/invoice-credits'
import { CashAccountSelector } from '@/components/cash/CashAccountSelector'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { CashAccount } from '@/lib/cash'
import type { Dictionary } from '@/lib/localization'
import { MARKET_PROFILES } from '@/lib/market'
import { decimalToMinor, formatMoney, minorToDecimal } from '@/lib/money'

export function RecordRefundDialog({ noteId, remaining, dictionary, locale }: {
  noteId: string
  remaining: number
  dictionary: Dictionary
  locale: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [account, setAccount] = useState<CashAccount>('cash')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const copy = dictionary.invoiceCredit
  const market = MARKET_PROFILES.SA
  if (remaining <= 0) return null

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const amountMinor = decimalToMinor(String(new FormData(event.currentTarget).get('amount') ?? ''), market)
    if (amountMinor == null || amountMinor <= 0 || amountMinor > remaining) {
      setError(dictionary.cashSummary.amountError)
      return
    }
    setError('')
    startTransition(async () => {
      const result = await recordInvoiceRefundAction({ noteId, requestId, amountMinor, account })
      if (!result.ok) setError(result.error)
      else {
        toast.success(dictionary.notifications.refundRecorded)
        setOpen(false)
        setRequestId(crypto.randomUUID())
        router.refresh()
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={(value) => {
      if (!pending) { setOpen(value); setError('') }
    }}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>{copy.refund}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.refund}</DialogTitle>
          <DialogDescription>{copy.refundDue} · {formatMoney(remaining, market, locale)}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="refund-amount">{dictionary.amount}</Label>
            <Input id="refund-amount" name="amount" inputMode="decimal" required defaultValue={minorToDecimal(remaining, market)} />
          </div>
          <CashAccountSelector dictionary={dictionary} value={account} onChange={setAccount} disabled={pending} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={pending} onClick={() => setOpen(false)}>{dictionary.cancel}</Button>
            <Button type="submit" variant="success" disabled={pending}>{pending ? dictionary.saving : copy.refund}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
