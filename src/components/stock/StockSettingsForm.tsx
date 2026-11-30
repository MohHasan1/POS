'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { saveStockSettingsAction } from '@/actions/stock'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SettingsSection } from '@/components/ui/settings-section'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, minorToDecimal } from '@/lib/money'
import { baseStockUnit, stockUnits } from '@/lib/stock'
import type { Product } from '@/payload-types'

import { StockSellingPrices } from './StockSellingPrices'
import { PrintStockLabel, StockUnitSettings, type StockUnitDraft } from './StockUnitSettings'

export function StockSettingsForm({ dictionary, market, product }: {
  dictionary: Dictionary
  market: MarketProfile
  product: Product
}) {
  const router = useRouter()
  const copy = dictionary.stock
  const [track, setTrack] = useState(product.trackStock === true)
  const [setupOpen, setSetupOpen] = useState(product.trackStock !== true)
  const [threshold, setThreshold] = useState(product.lowStockThreshold?.toString() ?? '')
  const [fallbackCost, setFallbackCost] = useState(minorToDecimal(product.unitCostMinor ?? 0, market))
  const [units, setUnits] = useState<StockUnitDraft[]>(() => {
    const configured = product.stockUnits?.length
      ? stockUnits({ ...product, trackStock: true })
      : stockUnits(product).map((unit) => ({ ...unit, buy: true }))
    return configured.map((unit) => ({
      ...unit, name: unit.key === baseStockUnit && !product.stockUnits?.length ? copy.piece : unit.name,
      price: minorToDecimal(unit.priceMinor, market), externalCode: unit.externalCode ?? '',
    }))
  })
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [pending, startTransition] = useTransition()

  function changeUnits(change: (current: StockUnitDraft[]) => StockUnitDraft[]) {
    setSaved(false)
    setUnits(change)
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaved(false)
    setError('')
    const rows = units.map(({ price, ...unit }) => ({
      ...unit, priceMinor: decimalToMinor(price, market) ?? undefined,
    }))
    const missingPrice = track && rows.find((row) => row.sell && row.priceMinor === undefined)
    if (missingPrice) {
      setError(copy.invalidSellingPrice)
      event.currentTarget.querySelector<HTMLInputElement>('#stock-selling-price-' + missingPrice.key)?.focus()
      return
    }
    const fallbackUnitCostMinor = fallbackCost.trim() ? decimalToMinor(fallbackCost, market) : 0
    if (track && fallbackUnitCostMinor === null) {
      setError(dictionary.unitCostError)
      event.currentTarget.querySelector<HTMLInputElement>('#stock-fallback-cost')?.focus()
      return
    }

    startTransition(async () => {
      const result = await saveStockSettingsAction({
        productId: product.id, trackStock: track, units: rows,
        fallbackUnitCostMinor: track ? fallbackUnitCostMinor ?? undefined : undefined,
        lowStockThreshold: threshold.trim() ? Number(threshold) : undefined,
      })
      if (!result.ok) {
        setSetupOpen(true)
        setError(result.error)
        return
      }
      setSaved(true)
      router.refresh()
    })
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-4 rounded-xl bg-card p-4 shadow-sm">
      {track && <StockSellingPrices dictionary={dictionary} currency={market.currencyCode} units={units.filter(({ sell }) => sell)}
        onPriceChange={(key, price) => changeUnits((current) => current.map((entry) => entry.key === key ? { ...entry, price } : entry))} />}

      {track && (
        <div className="space-y-1.5">
          <Label htmlFor="stock-fallback-cost">{copy.fallbackCostLabel} ({market.currencyCode})</Label>
          <Input id="stock-fallback-cost" className="max-w-44" inputMode="decimal" value={fallbackCost} onChange={(event) => {
            setSaved(false)
            setFallbackCost(event.target.value)
          }} />
          <p className="text-xs text-muted-foreground">{copy.fallbackCost}</p>
        </div>
      )}
      <SettingsSection title={copy.stockSetup} open={setupOpen} onOpenChange={setSetupOpen}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <Label className="flex items-start gap-2">
            <Checkbox checked={track} disabled={Boolean(product.stockRevision)} onCheckedChange={(checked) => { setSaved(false); setTrack(checked === true) }} />
            <span>{copy.track}<span className="block text-xs text-muted-foreground">{copy.trackingHint}</span></span>
          </Label>
          {track && <Label className="grid gap-1.5">{copy.lowThreshold}
            <Input className="w-32" type="number" min={0} step={1} value={threshold} onChange={(event) => { setSaved(false); setThreshold(event.target.value) }} />
          </Label>}
        </div>
        {track ? <StockUnitSettings dictionary={dictionary} product={product} units={units} onChange={changeUnits} /> : (
          <div className="flex flex-wrap items-end gap-3">
            <Label className="grid gap-1.5">{copy.externalCode}
              <Input value={units.find(({ key }) => key === baseStockUnit)?.externalCode ?? ''} maxLength={80}
                onChange={(event) => changeUnits((current) => current.map((unit) => unit.key === baseStockUnit
                  ? { ...unit, externalCode: event.target.value } : unit))} />
            </Label>
            <PrintStockLabel productId={product.id} unit={baseStockUnit} label={copy.printLabel} />
          </div>
        )}
      </SettingsSection>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {saved && <p role="status" className="text-sm text-foreground">{dictionary.saved}</p>}
      <Button type="submit" variant="success" disabled={pending}>{pending ? dictionary.saving : dictionary.save}</Button>
    </form>
  )
}
