import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { PurchasePreview } from '@/services/purchase-corrections'

export function PurchaseCorrectionReview({ preview, dictionary, money, pending, error, onCancel, onConfirm }: {
  preview: PurchasePreview
  dictionary: Dictionary
  money: (amount: number) => string
  pending: boolean
  error: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const [confirmed, setConfirmed] = useState(false)
  const copy = dictionary.purchaseDetails
  const method = preview.direct === 'bank' ? dictionary.payment_bank_transfer : dictionary.payment_cash
  const rows = [
    [copy.goods, preview.goodsBefore, preview.goodsAfter],
    [preview.direct ? method : dictionary.amountPaid, preview.paidBefore, preview.paidAfter],
    [copy.recordBalance, preview.balanceBefore, preview.balanceAfter],
  ] as const
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onCancel() }}>
      <DialogContent size="lg" showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>{copy.editing}</DialogTitle>
          <DialogDescription>{copy.correctionHelp}</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[1fr_auto] gap-2 text-sm tabular-nums">
          {rows.map(([label, before, after]) => <div key={label} className="contents">
            <dt>{label}</dt><dd className="text-right">{money(before)} → <strong>{money(after)}</strong></dd>
          </div>)}
          <dt>{copy.moneyOutChange}</dt><dd className="text-right font-semibold">{money(preview.moneyOutChange)}</dd>
          <dt>{copy.profitChange}</dt><dd className="text-right font-semibold">{money(preview.profitChange)}</dd>
        </dl>
        {preview.recordChanged && <p className="text-sm font-medium">{copy.changeRecord}</p>}
        {preview.stock.map((row, index) => (
          <div key={index} className="rounded-lg bg-muted/40 p-3 text-sm">
            <p className="mb-1 font-semibold wrap-anywhere">{row.name}</p>
            <div className="flex justify-between gap-2"><span>{copy.stockImpact}</span><span>{row.before} → {row.onHand}</span></div>
            <div className="flex justify-between gap-2"><span>{copy.stockValue}</span><span>{money(row.oldValue)} → {money(row.value)}</span></div>
          </div>
        ))}
        {preview.confirmDirectPayment && <Label className="flex gap-2">
          <Checkbox checked={confirmed} onCheckedChange={(checked) => setConfirmed(checked === true)} />
          {copy.confirmPayment}
        </Label>}
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="cancel" disabled={pending} onClick={onCancel}>{dictionary.cancel}</Button>
          <Button type="button" variant="success" disabled={pending || (preview.confirmDirectPayment && !confirmed)}
            onClick={onConfirm}>{pending ? dictionary.saving : copy.confirmChanges}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
