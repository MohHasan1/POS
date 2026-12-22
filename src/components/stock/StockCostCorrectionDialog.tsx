'use client'

import { toast } from '@/components/ui/sonner'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { correctCountCostsAction } from '@/actions/stock'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { parseStockCostRate } from '@/lib/stock-cost-rate'
import { formatMoney } from '@/lib/money'
import type { BuyingEstimate } from '@/lib/product-pricing'
import { countPriceUnits, countValue, formatCountCostPerPiece, isUnpricedCount, resolveCountPrice } from '@/lib/stock-count-cost'
import type { Product, StockMovement } from '@/payload-types'
import { CountCostFields } from './CountCostFields'

export function StockCostCorrectionDialog({ dictionary, market, product, lot, estimates }: {
  dictionary: Dictionary; market: MarketProfile; product: Product; lot: StockMovement
  estimates: Record<string, BuyingEstimate>
}) {
  const router = useRouter()
  const copy = dictionary.stock
  const units = countPriceUnits(product)
  const defaultUnit = units.find(({ key }) => key === lot.countCostUnitKey) ?? units.find(({ sell }) => sell) ?? units[0]
  const [unitKey, setUnitKey] = useState(defaultUnit.key)
  const [manual, setManual] = useState('')
  const [open, setOpen] = useState(false)
  const [id, setId] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const manualSubminor = manual.trim() ? parseStockCostRate(manual, market) : undefined
  const suggested = resolveCountPrice(product, estimates, unitKey)
  const price = manualSubminor === null ? undefined : resolveCountPrice(product, estimates, unitKey, undefined, manualSubminor)
  const newCost = price ? countValue(price, lot.remainingPieces) : undefined
  const money = (amount: number) => formatMoney(amount, market, market.locale)
  const missing = isUnpricedCount(lot)
  const currentPerPiece = missing ? '—' : formatCountCostPerPiece(lot.remainingCostMinor, lot.remainingPieces, market)
  const correctedPerPiece = price ? formatCountCostPerPiece(price.amountMinor, price.pieces, market, price.amountSubminor) : '—'

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (newCost === undefined || manualSubminor === null) return
    const note = String(new FormData(event.currentTarget).get('note') ?? '')
    const input = { id, productId: product.id, movementId: lot.id,
      expectedRemainingPieces: lot.remainingPieces, expectedRemainingCostMinor: lot.remainingCostMinor,
      expectedNewCostMinor: newCost, unitKey, manualSubminor, note }
    setError('')
    startTransition(async () => {
      const result = await correctCountCostsAction([input])
      if (!result.ok) { setError(result.error); return }
      toast.success(dictionary.notifications.costCorrected)
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <Dialog open={open} onOpenChange={(value) => {
      if (pending) return
      if (value) { setManual(''); setUnitKey(defaultUnit.key); setId(crypto.randomUUID()); setError('') }
      setOpen(value)
    }}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>{copy.correctCost}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.correctCost} · {product.nameEnglish}</DialogTitle>
          <DialogDescription>{copy.correctCostHint}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <p className="text-sm">{copy.remainingPieces} <strong>{lot.remainingPieces}</strong></p>
          <CountCostFields dictionary={dictionary} market={market} product={product} unitKey={unitKey}
            onUnitChange={(key) => { setUnitKey(key); setManual('') }} manual={manual} onManualChange={setManual} suggested={suggested} />
          <Table className="text-sm">
            <TableHeader><TableRow>
              <TableHead><span className="sr-only">{copy.costUnit}</span></TableHead>
              <TableHead className="text-right">{copy.currentValue}</TableHead>
              <TableHead className="text-right">{copy.correctedValue}</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="whitespace-normal">{copy.costPerPiece}</TableCell>
                <TableCell className="text-right tabular-nums">{currentPerPiece}</TableCell>
                <TableCell className="text-right tabular-nums">{correctedPerPiece}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell className="whitespace-normal font-medium">{copy.stockValue}</TableCell>
                <TableCell className="text-right tabular-nums">{missing ? '—' : money(lot.remainingCostMinor)}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{newCost === undefined ? '—' : money(newCost)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
          <Label className="grid gap-1.5">{dictionary.reason}<Input name="note" maxLength={500} /></Label>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={pending} onClick={() => setOpen(false)}>{dictionary.cancel}</Button>
            <Button type="submit" variant="success" disabled={pending || newCost === undefined}>{pending ? dictionary.saving : dictionary.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
