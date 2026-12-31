'use client'

import { notifySuccess } from '@/components/ui/sonner'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { saveStockSettingsAction } from '@/actions/stock'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { parseStockCostRate, stockRateDecimal } from '@/lib/stock-cost-rate'
import { decimalToMinor, minorToDecimal } from '@/lib/money'
import type { BuyingUnitPrices } from '@/lib/product-pricing'
import { baseStockUnit, stockUnitDefinitionId, stockUnits, validSellingLimits } from '@/lib/stock'
import type { StockUnitDefinitionSummary } from '@/lib/stock-unit-definitions'
import type { Product } from '@/payload-types'

import { StockUnitPrices } from './StockUnitPrices'
import { StockThresholdField } from './StockThresholdField'
import { PrintStockLabel, StockUnitSettings, type StockUnitDraft } from './StockUnitSettings'

export function StockSettingsForm({ dictionary, market, product, definitions, prices }: {
  dictionary: Dictionary
  market: MarketProfile
  product: Product
  definitions: StockUnitDefinitionSummary[]
  prices: Record<string, BuyingUnitPrices>
}) {
  const router = useRouter()
  const copy = dictionary.stock
  const [track, setTrack] = useState(product.trackStock === true)
  const [threshold, setThreshold] = useState(product.lowStockThreshold?.toString() ?? '')
  const [units, setUnits] = useState<StockUnitDraft[]>(() => {
    const configured = product.trackStock && product.stockUnits?.length
      ? stockUnits({ ...product, trackStock: true })
      : stockUnits(product).map((unit) => ({ ...unit, buy: true }))
    return configured.map((unit) => ({
      key: unit.key, name: unit.name, pieces: unit.pieces, buy: unit.buy, sell: unit.sell,
      definitionId: stockUnitDefinitionId(unit.definition),
      price: minorToDecimal(unit.priceMinor, market),
      fallback: unit.fallbackCostMinor == null ? '' : stockRateDecimal(unit.fallbackCostMinor, unit.fallbackCostSubminor, market),
      minPrice: unit.minSellingPriceMinor == null ? '' : minorToDecimal(unit.minSellingPriceMinor, market),
      maxPrice: unit.maxSellingPriceMinor == null ? '' : minorToDecimal(unit.maxSellingPriceMinor, market),
      useFallbackCost: unit.useFallbackCost ?? false,
    }))
  })
  const [service, setService] = useState<StockUnitDraft>(() => ({
    ...units[0], fallback: minorToDecimal(product.unitCostMinor ?? 0, market),
  }))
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

    const drafts = track ? units : [service]
    const rows = drafts.map(({ key, definitionId, buy, sell, price, fallback, minPrice, maxPrice, useFallbackCost }) => ({
      key, definitionId, buy, sell,
      priceMinor: decimalToMinor(price, market) ?? undefined,
      minSellingPriceMinor: decimalToMinor(minPrice, market),
      maxSellingPriceMinor: decimalToMinor(maxPrice, market),
      fallbackCostSubminor: track ? parseStockCostRate(fallback, market) : undefined,
      useFallbackCost,
    }))
    if (rows.some(({ sell, priceMinor }) => sell && priceMinor === undefined)) {
      setError(copy.invalidSellingPrice)
      return
    }
    if (rows.some((row, index) => !validSellingLimits(row) ||
      (drafts[index].minPrice.trim() && row.minSellingPriceMinor === null) ||
      (drafts[index].maxPrice.trim() && row.maxSellingPriceMinor === null))) {
      setError(copy.invalidPriceLimits)
      return
    }
    if (track && rows.some((row, index) => drafts[index].fallback.trim() && row.fallbackCostSubminor === null)) {
      setError(copy.invalidFallbackPrice)
      return
    }
    if (track && rows.some(({ useFallbackCost, fallbackCostSubminor }) => useFallbackCost && fallbackCostSubminor == null)) {
      setError(copy.missingFallbackCost)
      return
    }
    const serviceCost = decimalToMinor(service.fallback, market)
    if (!track && serviceCost === null) {
      setError(copy.invalidBuyingCost)
      return
    }

    startTransition(async () => {
      const result = await saveStockSettingsAction({
        productId: product.id, trackStock: track, units: track ? rows : [],
        servicePrices: track ? undefined : {
          priceMinor: rows[0].priceMinor!, unitCostMinor: serviceCost!,
          minSellingPriceMinor: rows[0].minSellingPriceMinor, maxSellingPriceMinor: rows[0].maxSellingPriceMinor,
        },
        lowStockThreshold: threshold.trim() ? Number(threshold) : undefined,
      })
      if (!result.ok) { setError(result.error); return }
      notifySuccess(dictionary, 'stockSettingsSaved')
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
          {track && <StockThresholdField className="w-32" label={copy.lowThreshold} value={threshold} onChange={setThreshold} />}
        </div>
      </section>
      {track ? <StockUnitSettings dictionary={dictionary} market={market} product={product}
        units={units} definitions={definitions} prices={prices} onChange={changeUnits} /> : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">{copy.buyingPriceNotice}{market.taxMode === 'saudiVat' && ' ' + copy.buyingPriceNoticeVat}</p>
          <StockUnitPrices dictionary={dictionary} market={market} unit={service} service
            onChange={(patch) => setService((current) => ({ ...current, ...patch }))} />
          <PrintStockLabel productId={product.id} unit={baseStockUnit} label={copy.printLabel} />
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" variant="success" size="lg" disabled={pending}>{pending ? dictionary.saving : dictionary.save}</Button>
    </form>
  )
}
