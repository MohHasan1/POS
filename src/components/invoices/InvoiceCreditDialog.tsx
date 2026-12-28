'use client'

import { notifySuccess } from '@/components/ui/sonner'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { classifyCashSalesAction } from '@/actions/cash'
import { issueInvoiceCreditAction } from '@/actions/invoice-credits'
import { CashAccountSelector } from '@/components/cash/CashAccountSelector'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type { CashAccount } from '@/lib/cash'
import { calculateCreditItems, type InvoiceCreditInput } from '@/lib/invoice-credit'
import type { Dictionary } from '@/lib/localization'
import { MARKET_PROFILES } from '@/lib/market'
import { decimalToMinor, formatMoney, formatQuantity } from '@/lib/money'
import type { Invoice } from '@/payload-types'
import type { InvoiceCreditContext } from '@/services/invoice-credits'

type Kind = InvoiceCreditInput['kind']
type RowDraft = { value: string; restock?: boolean }

function quantityMilliunits(value: string) {
  if (!/^\d+(\.\d{1,3})?$/.test(value.trim())) return 0
  return Math.round(Number(value) * 1_000)
}

export function InvoiceCreditDialog({ invoice, credit, dictionary, locale, onClose }: {
  invoice: Pick<Invoice, 'id' | 'invoiceNumber' | 'items'>
  credit: InvoiceCreditContext
  dictionary: Dictionary
  locale: string
  onClose: () => void
}) {
  const router = useRouter()
  const copy = dictionary.invoiceCredit
  const [kind, setKind] = useState<Kind>('return')
  const [reason, setReason] = useState(copy.returnReason)
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({})
  const [restockAll, setRestockAll] = useState(true)
  const [immediate, setImmediate] = useState(false)
  const [account, setAccount] = useState<CashAccount>('cash')
  const [requestId] = useState(() => crypto.randomUUID())
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState('')
  const market = MARKET_PROFILES.SA
  const money = (amount: number) => formatMoney(amount, market, locale)
  const selected = Object.entries(drafts).filter(([, row]) => row.value.trim())
  const items = (kind === 'return' || kind === 'discount') ? selected.map(([invoiceItemId, row]) => ({
    invoiceItemId,
    ...(kind === 'discount' ? { netMinor: decimalToMinor(row.value, market) ?? 0 }
      : { quantityMilliunits: quantityMilliunits(row.value), restock: row.restock }),
  })) : []
  const available = credit.available.filter(({ remaining }) => remaining.net || remaining.vat)
  let preview: ReturnType<typeof calculateCreditItems> = []
  try {
    preview = calculateCreditItems(invoice, credit.notes, { kind, items, restockAll })
  } catch {
    // An incomplete field has no valid preview yet.
  }
  const total = preview.reduce((sum, row) => sum + row.totalMinor, 0)
  const vat = preview.reduce((sum, row) => sum + row.vatMinor, 0)
  const collect = credit.tender.vatExcluded ? total - vat : total
  const balanceReduction = Math.min(credit.tender.remainingMinor, collect)
  const refund = Math.max(0, collect - balanceReduction)
  const canIssue = credit.tender.verified && total > 0 && reason.trim() && !pending

  function submit() {
    setError('')
    startTransition(async () => {
      const result = await issueInvoiceCreditAction({
        invoiceId: invoice.id, requestId, kind, items, reason, restockAll,
        expectedCreditMinor: total, expectedPaidMinor: credit.tender.paidMinor,
        refundAccount: immediate && refund > 0 ? account : undefined,
      })
      if (!result.ok) setError(result.error)
      else {
        notifySuccess(dictionary, 'creditIssued')
        router.push(`/credit-notes/${result.id}`)
      }
    })
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>{copy.returnOrCorrect} · {invoice.invoiceNumber}</DialogTitle>
          <DialogDescription>{copy.help}</DialogDescription>
        </DialogHeader>
        <Select value={kind} onValueChange={(value) => {
          if (!value) return
          setKind(value)
          setReason(copy[`${value}Reason`])
          setDrafts({})
          setError('')
        }}>
          <SelectTrigger aria-label={copy.returnOrCorrect} className="w-full"><SelectValue>{copy[kind]}</SelectValue></SelectTrigger>
          <SelectContent>
            {(['return', 'discount', 'reverse', 'replace'] as const).map((option) => <SelectItem key={option} value={option}>{copy[option]}</SelectItem>)}
          </SelectContent>
        </Select>
        {(kind === 'return' || kind === 'discount') && (
          <div className="space-y-2">
            {available.map(({ id, item, remaining }) => (
              <div key={id} className="grid gap-2 rounded-lg bg-muted/60 p-3 sm:grid-cols-2">
                <div>
                  <p className="font-medium">{item.descriptionEnglish}</p>
                  <p className="text-xs text-muted-foreground" dir="auto">{item.descriptionArabic}</p>
                  <p className="text-sm text-muted-foreground">{copy.available} · {kind === 'return'
                    ? formatQuantity(remaining.quantity, locale)
                    : money(remaining.net)}</p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`credit-${id}`}>{kind === 'return' ? copy.returnQuantity : copy.reducedAmount}</Label>
                  <Input id={`credit-${id}`} inputMode="decimal" value={drafts[id]?.value ?? ''} placeholder="0"
                    onChange={(event) => setDrafts((current) => ({ ...current, [id]: { ...current[id], value: event.target.value } }))} />
                  {kind === 'return' && item.stock?.posted && (
                    <Label className="flex items-center gap-2">
                      <Checkbox checked={drafts[id]?.restock ?? false} onCheckedChange={(checked) =>
                        setDrafts((current) => ({ ...current, [id]: { value: current[id]?.value ?? '', restock: checked === true } }))} />
                      {copy.restock}
                    </Label>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        {kind === 'replace' ? <p className="text-sm text-muted-foreground">{copy.carryHelp}</p> :
          <div className="space-y-1.5">
            <Label htmlFor="credit-reason">{copy.reason}</Label>
            <Textarea id="credit-reason" dir="rtl" value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
          </div>}
        {kind === 'reverse' && (
          <Label className="flex items-center gap-2">
            <Checkbox checked={restockAll} onCheckedChange={(checked) => setRestockAll(checked === true)} />
            {copy.restoreReversed}
          </Label>
        )}
        {!credit.tender.verified && <div className="space-y-2 rounded-lg bg-muted/60 p-3">
          <p className="text-sm">{copy.verify}</p>
          <CashAccountSelector dictionary={dictionary} value={account} onChange={setAccount} disabled={pending} />
          <Button variant="outline" size="sm" disabled={pending} onClick={() => {
            setError('')
            startTransition(async () => {
              const result = await classifyCashSalesAction({ invoiceIds: [invoice.id], account })
              if (!result.ok) setError(result.error)
              else {
                notifySuccess(dictionary, 'paymentMethodUpdated')
                router.refresh()
              }
            })
          }}>{copy.verifyReceipt}</Button>
        </div>}
        {preview.length > 0 && kind !== 'replace' && (
          <dl className="grid grid-cols-2 gap-1 rounded-lg bg-muted/60 p-3 text-sm tabular-nums">
            <dt>{dictionary.subtotal}</dt><dd className="text-right">{money(total - vat)}</dd>
            <dt>{dictionary.vat}</dt><dd className="text-right">{money(vat)}</dd>
            <dt className="font-semibold">{dictionary.total}</dt><dd className="text-right font-semibold">{money(total)}</dd>
            {balanceReduction > 0 && <><dt>{copy.reduceBalance}</dt><dd className="text-right">{money(balanceReduction)}</dd></>}
            {refund > 0 && <><dt>{copy.refundDue}</dt><dd className="text-right">{money(refund)}</dd></>}
          </dl>
        )}
        {refund > 0 && kind !== 'replace' && (
          <div className="space-y-2">
            <Label className="flex items-center gap-2">
              <Checkbox checked={immediate} onCheckedChange={(checked) => setImmediate(checked === true)} />
              {copy.now}
            </Label>
            {immediate && <CashAccountSelector dictionary={dictionary} value={account} onChange={setAccount} disabled={pending} />}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="cancel" disabled={pending} onClick={onClose}>{dictionary.cancel}</Button>
          {kind === 'replace' && canIssue
            ? <Link className={buttonVariants({ variant: 'outline' })} href={`/checkout?replace=${encodeURIComponent(invoice.id)}`}>{copy.continue}</Link>
            : <Button variant="success" disabled={!canIssue || kind === 'replace'} onClick={submit}>{pending ? dictionary.saving : copy.issue}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
