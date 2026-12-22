'use client'

import { toast } from '@/components/ui/sonner'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { adjustStockCountAction } from '@/actions/stock'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { parseStockCostRate } from '@/lib/stock-cost-rate'
import { formatMoney } from '@/lib/money'
import { countPriceUnits, countValue, resolveCountPrice } from '@/lib/stock-count-cost'
import type { BuyingEstimate } from '@/lib/product-pricing'
import { CountCostFields } from './CountCostFields'
import type { Product } from '@/payload-types'

export function StockCountDialog({ dictionary, market, product, estimates }: {
  dictionary: Dictionary
  market: MarketProfile
  product: Product
  estimates: Record<string, BuyingEstimate>
}) {
  const router = useRouter()
  const copy = dictionary.stock
  const [open, setOpen] = useState(false)
  const [counted, setCounted] = useState('')
  const [manual, setManual] = useState('')
  const units = countPriceUnits(product)
  const defaultUnit = units.find(({ sell }) => sell) ?? units[0]
  const [unitKey, setUnitKey] = useState(defaultUnit.key)
  const [requestId, setRequestId] = useState('')
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const initialCount = product.stockOnHand ?? 0

  const added = Math.max(0, Number(counted) - initialCount)
  const manualSubminor = manual.trim() ? parseStockCostRate(manual, market) : undefined
  const suggested = resolveCountPrice(product, estimates, unitKey)
  const price = manualSubminor === null ? undefined : resolveCountPrice(product, estimates, unitKey, undefined, manualSubminor)
  const preview = price && Number.isSafeInteger(added) ? countValue(price, added) : undefined

  function changeOpen(value: boolean) {
    if (pending) return
    if (value) {
      setCounted(String(Math.max(0, initialCount)))
      setManual('')
      setUnitKey(defaultUnit.key)
      setRequestId(crypto.randomUUID())
      setRevision(product.stockRevision ?? 0)
      setError('')
    }
    setOpen(value)
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const unitCostSubminor = added > 0 ? manualSubminor : undefined
    if (unitCostSubminor === null) { setError(copy.invalidRows); return }
    setError('')
    startTransition(async () => {
      const result = await adjustStockCountAction({
        id: requestId, productId: product.id, countedPieces: Number(counted), expectedRevision: revision,
        unitCostSubminor, costUnitKey: unitKey, note: String(fields.get('note') ?? ''),
      })
      if (!result.ok) { setError(result.error); router.refresh(); return }
      toast.success(dictionary.saved)
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger render={<Button type="button" variant="success" size="sm" />}>{copy.adjust}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.adjust} · {product.nameEnglish}</DialogTitle>
          <DialogDescription>{copy.adjustHint} {copy.onHand} {initialCount}.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <Label className="grid gap-1.5">{copy.counted}<Input type="number" min={0} step={1} required value={counted} onChange={(event) => setCounted(event.target.value)} /></Label>
          {added > 0 && <>
            <CountCostFields dictionary={dictionary} market={market} product={product} unitKey={unitKey}
              onUnitChange={(key) => { setUnitKey(key); setManual('') }} manual={manual} onManualChange={setManual} suggested={suggested} />
            <div className="rounded-lg bg-muted/40 p-3 text-sm">
              {copy.initialCost} <strong className="float-right">{preview === undefined ? copy.costNotSet : formatMoney(preview, market)}</strong>
            </div>
          </>}
          <Label className="grid gap-1.5">{dictionary.reason}<Textarea name="note" required maxLength={500} /></Label>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={pending} onClick={() => changeOpen(false)}>{dictionary.cancel}</Button>
            <Button variant="success" type="submit" disabled={pending}>{pending ? dictionary.saving : dictionary.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
