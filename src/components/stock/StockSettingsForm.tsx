'use client'

import { toast } from '@/components/ui/sonner'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { saveStockSettingsAction } from '@/actions/stock'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { parseStockCostRate, stockRateDecimal } from '@/lib/stock-cost-rate'
import { decimalToMinor, minorToDecimal } from '@/lib/money'
import type { BuyingEstimate } from '@/lib/product-pricing'
import { baseStockUnit, stockUnitDefinitionId, stockUnits } from '@/lib/stock'
import type { StockUnitDefinitionSummary } from '@/lib/stock-unit-definitions'
import type { Product } from '@/payload-types'

import { PrintStockLabel, StockUnitSettings, type StockUnitDraft } from './StockUnitSettings'

export function StockSettingsForm({ dictionary, market, product, definitions, estimates }: {
  dictionary: Dictionary
  market: MarketProfile
  product: Product
  definitions: StockUnitDefinitionSummary[]
  estimates: Record<string, BuyingEstimate>
}) {
  const router = useRouter()
  const copy = dictionary.stock
  const [track, setTrack] = useState(product.trackStock === true)
  const [threshold, setThreshold] = useState(product.lowStockThreshold?.toString() ?? '')
  const [units, setUnits] = useState<StockUnitDraft[]>(() => {
    const configured = product.stockUnits?.length
      ? stockUnits({ ...product, trackStock: true })
      : stockUnits(product).map((unit) => ({ ...unit, buy: true }))
    return configured.map((unit) => ({
      key: unit.key, name: unit.name, pieces: unit.pieces, buy: unit.buy, sell: unit.sell,
      definitionId: stockUnitDefinitionId(unit.definition),
      price: minorToDecimal(unit.priceMinor, market),
      fallback: unit.fallbackCostMinor == null ? '' : stockRateDecimal(unit.fallbackCostMinor, unit.fallbackCostSubminor, market),
      customBuyingPrice: unit.customBuyingPriceMinor == null ? '' : stockRateDecimal(unit.customBuyingPriceMinor, unit.customBuyingPriceSubminor, market),
      useCustomBuyingPrice: unit.useCustomBuyingPrice ?? false,
      externalCode: unit.externalCode ?? '',
    }))
  })
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  function changeUnits(change: (current: StockUnitDraft[]) => StockUnitDraft[]) {
    setUnits(change)
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (track && (!units.some(({ buy }) => buy) || !units.some(({ sell }) => sell))) {
      setError(copy.requireBuyingAndSellingUnit)
      return
    }

    const rows = units.map(({ key, definitionId, buy, sell, externalCode, price, fallback, customBuyingPrice, useCustomBuyingPrice }) => ({
      key, definitionId, buy, sell, externalCode,
      priceMinor: decimalToMinor(price, market) ?? undefined,
      fallbackCostSubminor: parseStockCostRate(fallback, market),
      useCustomBuyingPrice,
      customBuyingPriceSubminor: parseStockCostRate(customBuyingPrice, market),
    }))
    const form = event.currentTarget
    const missingPrice = track && rows.find(({ sell, priceMinor }) => sell && priceMinor === undefined)
    if (missingPrice) {
      setError(copy.invalidSellingPrice)
      form.querySelector<HTMLInputElement>('#stock-selling-price-' + missingPrice.key)?.focus()
      return
    }
    const invalidFallback = track && rows.find(({ fallbackCostSubminor }, index) =>
      units[index].fallback.trim() && fallbackCostSubminor === null)
    if (invalidFallback) {
      setError(copy.invalidFallbackPrice)
      form.querySelector<HTMLInputElement>('#stock-fallback-price-' + invalidFallback.key)?.focus()
      return
    }
    const invalidCustom = track && rows.find(({ useCustomBuyingPrice, customBuyingPriceSubminor }) =>
      useCustomBuyingPrice && customBuyingPriceSubminor === null)
    if (invalidCustom) {
      setError(copy.invalidCustomBuyingPrice)
      form.querySelector<HTMLInputElement>('#stock-custom-price-' + invalidCustom.key)?.focus()
      return
    }

    startTransition(async () => {
      const result = await saveStockSettingsAction({
        productId: product.id, trackStock: track, units: rows,
        lowStockThreshold: threshold.trim() ? Number(threshold) : undefined,
      })
      if (!result.ok) { setError(result.error); return }
      toast.success(dictionary.saved)
      router.refresh()
    })
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-5 rounded-xl bg-card p-4 shadow-sm">
      <section aria-labelledby="stock-tracking-settings" className="space-y-3">
        <h2 id="stock-tracking-settings" className="font-semibold">{copy.trackingSettings}</h2>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Label className="flex items-start gap-2">
            <Checkbox aria-label={copy.track} checked={track} disabled={product.trackStock === true || Boolean(product.stockRevision)}
              onCheckedChange={(checked) => { setTrack(checked === true) }} />
            <span>{copy.track}
              <span className="block text-xs text-muted-foreground">
                {product.trackStock ? copy.trackLocked : copy.trackingHint}
              </span>
            </span>
          </Label>
          {track && <Label className="grid gap-1.5">{copy.lowThreshold}
            <Input className="w-32" type="number" min={0} step={1} value={threshold} onChange={(event) => { setThreshold(event.target.value) }} />
          </Label>}
        </div>
      </section>
      {track ? <StockUnitSettings dictionary={dictionary} market={market} product={product}
        units={units} definitions={definitions} estimates={estimates} onChange={changeUnits} /> : (
        <div className="flex flex-wrap items-end gap-3">
          <Label className="grid gap-1.5">{copy.externalCode}
            <Input value={units.find(({ key }) => key === baseStockUnit)?.externalCode ?? ''} maxLength={80}
              onChange={(event) => changeUnits((current) => current.map((unit) => unit.key === baseStockUnit
                ? { ...unit, externalCode: event.target.value } : unit))} />
          </Label>
          <PrintStockLabel productId={product.id} unit={baseStockUnit} label={copy.printLabel} />
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" variant="success" size="lg" disabled={pending}>{pending ? dictionary.saving : dictionary.save}</Button>
    </form>
  )
}
