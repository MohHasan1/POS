'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { adjustStockCountAction } from '@/actions/stock'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { notifySuccess } from '@/components/ui/sonner'
import { Textarea } from '@/components/ui/textarea'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import type { BuyingEstimate } from '@/lib/product-pricing'
import { baseStockUnit, maxStockAmount, stockCostRateSchema } from '@/lib/stock'
import { parseStockCostRate } from '@/lib/stock-cost-rate'
import { previewStockCount, stockCountDraft, type StockCountDraft } from '@/lib/stock-count'
import { countPriceUnits, countValue, resolveCountPrice } from '@/lib/stock-count-cost'
import type { Product } from '@/payload-types'
import { StockCountCost } from './StockCountCost'
import { StockCountFields } from './StockCountFields'

export function StockCountDialog({ dictionary, market, numberLocale, product, estimates }: {
  dictionary: Dictionary
  market: MarketProfile
  numberLocale: string
  product: Product
  estimates: Record<string, BuyingEstimate>
}) {
  const router = useRouter()
  const copy = dictionary.stock
  const onHand = product.stockOnHand ?? 0
  const currentRevision = product.stockRevision ?? 0
  const costUnits = countPriceUnits(product)
  const defaultCostUnit = costUnits.find(({ sell }) => sell)?.key ?? baseStockUnit
  const units = [...costUnits].sort((a, b) => a.pieces - b.pieces)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(() => stockCountDraft('set', onHand))
  const [manual, setManual] = useState('')
  const [costUnitKey, setCostUnitKey] = useState(defaultCostUnit)
  const [reason, setReason] = useState('')
  const [requestId, setRequestId] = useState('')
  const [revision, setRevision] = useState(currentRevision)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const needsReview = revision !== currentRevision
  const quantityUnit = units.find(({ key }) => key === draft.unitKey)
  const preview = previewStockCount(onHand, draft, quantityUnit?.pieces ?? 0)
  const added = preview.status === 'ready' ? Math.max(0, preview.change) : 0
  const priceUnit = units.some(({ key }) => key === costUnitKey) ? costUnitKey : defaultCostUnit
  const suggested = added ? resolveCountPrice(product, estimates, priceUnit) : undefined
  const manualSubminor = added && manual.trim() ? parseStockCostRate(manual, market) : undefined
  const price = manualSubminor == null ? suggested : resolveCountPrice(product, estimates, priceUnit, undefined, manualSubminor)
  const total = price ? countValue(price, added) : undefined
  const invalidCost = (manualSubminor !== undefined && !stockCostRateSchema.safeParse(manualSubminor).success) ||
    (priceUnit !== costUnitKey && !!manual.trim()) ||
    (total !== undefined && total > maxStockAmount)
  const canSave = preview.status === 'ready' && !needsReview && !invalidCost && !!reason.trim() && !pending

  function resetCost(key: string) {
    setCostUnitKey(key)
    setManual('')
  }

  function changeDraft(next: StockCountDraft) {
    if (next.mode !== draft.mode) resetCost(defaultCostUnit)
    setDraft(next)
    setError('')
  }

  function acceptCurrentCount() {
    setRevision(currentRevision)
    setRequestId(crypto.randomUUID())
    setError('')
  }

  function changeOpen(next: boolean) {
    if (pending) return
    if (next) {
      setDraft(stockCountDraft('set', onHand))
      resetCost(defaultCostUnit)
      setReason('')
      acceptCurrentCount()
    }
    setOpen(next)
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave || preview.status !== 'ready' || manualSubminor === null) return
    setError('')
    startTransition(async () => {
      const result = await adjustStockCountAction({
        id: requestId, productId: product.id, countedPieces: preview.countedPieces, expectedRevision: revision,
        unitCostSubminor: manualSubminor, costUnitKey: added ? priceUnit : undefined, note: reason.trim(),
      })
      if (!result.ok) {
        setError(result.error)
        router.refresh()
        return
      }
      notifySuccess(dictionary, 'stockCountUpdated')
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger render={<Button type="button" variant="success" size="sm" />}>{copy.adjust}</DialogTrigger>
      <DialogContent size="md" showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{copy.adjust} · {product.nameEnglish}</DialogTitle>
          <DialogDescription>{copy.adjustHint}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <StockCountFields dictionary={dictionary} numberLocale={numberLocale} onHand={onHand} units={units}
            draft={draft} preview={preview} onChange={changeDraft} disabled={pending} />
          {needsReview && <div className="space-y-2 text-sm" role="alert">
            <p>{copy.countChanged}</p>
            <Button type="button" variant="outline" onClick={acceptCurrentCount} disabled={pending}>{copy.useUpdatedCount}</Button>
          </div>}
          {added > 0 && <StockCountCost product={product} dictionary={dictionary} market={market} numberLocale={numberLocale}
            unitKey={priceUnit} manual={manual} suggested={suggested} total={invalidCost ? undefined : total}
            invalid={invalidCost} onUnitChange={resetCost} onManualChange={setManual} />}
          <Label className="grid gap-1.5">{dictionary.reason}
            <Textarea name="note" required maxLength={500} value={reason} disabled={pending}
              onChange={(event) => setReason(event.target.value)} />
          </Label>
          {error && !needsReview && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={pending} onClick={() => changeOpen(false)}>{dictionary.cancel}</Button>
            <Button variant="success" type="submit" disabled={!canSave}>{pending ? dictionary.saving : dictionary.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
