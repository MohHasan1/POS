'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { correctSalePaymentMethodAction } from '@/actions/cash'
import { CashAccountSelector } from '@/components/cash/CashAccountSelector'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { formatMarketDate } from '@/lib/calendar'
import { invoicePaymentMethodLabel } from '@/lib/invoice-payment-methods'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { InvoiceSaleReceipt } from '@/services/cash-sale-review'

export function InvoicePaymentMethod({ invoiceId, receipt, dictionary, market, locale, bankPaymentPending }: {
  invoiceId: string
  receipt: InvoiceSaleReceipt
  bankPaymentPending?: boolean
  dictionary: Dictionary
  market: MarketProfile
  locale: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [account, setAccount] = useState(receipt.account)
  const [error, setError] = useState('')
  const [saving, startTransition] = useTransition()
  const copy = dictionary.cashSummary

  function changeOpen(value: boolean) {
    if (saving) return
    setAccount(receipt.account)
    setError('')
    setOpen(value)
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (account === receipt.account || saving) return
    setError('')
    startTransition(async () => {
      const result = await correctSalePaymentMethodAction({ invoiceId, receiptId: receipt.id, account })
      if (result.ok) {
        notifySuccess(dictionary, 'paymentMethodUpdated')
        setOpen(false)
        router.refresh()
      } else {
        setError(result.error)
      }
    })
  }

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
      <p>
        <span className="text-muted-foreground">{dictionary.paymentMethod}</span>
        <span className="ml-2 font-medium">{invoicePaymentMethodLabel(dictionary, [receipt.account === 'cash' ? 'cash' : 'bank_transfer'], bankPaymentPending)}</span>
      </p>
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
          {copy.correctPaymentMethod}
        </DialogTrigger>
        <DialogContent showCloseButton={!saving}>
          <DialogHeader>
            <DialogTitle>{copy.correctPaymentMethod}</DialogTitle>
            <DialogDescription>{copy.correctPaymentMethodHelp}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <p className="font-medium tabular-nums">
              {formatMoney(receipt.amountMinor, market, locale)} · {formatMarketDate(receipt.effectiveAt, market, locale)}
            </p>
            <CashAccountSelector dictionary={dictionary} value={account} onChange={setAccount} disabled={saving} />
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="cancel" disabled={saving} onClick={() => changeOpen(false)}>{dictionary.cancel}</Button>
              <Button type="submit" variant="success" disabled={saving || account === receipt.account}>
                {saving ? dictionary.saving : dictionary.saveCorrection}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
