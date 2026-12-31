import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { buyingPriceSourceLabel, preferredBuyingEstimate, type BuyingUnitPrices } from '@/lib/product-pricing'
import { formatStockRate, parseStockCostRate, stockRateSnapshot } from '@/lib/stock-cost-rate'

import type { StockUnitDraft } from './StockUnitSettings'

export function StockUnitPrices({ dictionary, market, unit, history, service, onChange }: {
  dictionary: Dictionary
  market: MarketProfile
  unit: StockUnitDraft
  history?: BuyingUnitPrices
  service?: boolean
  onChange: (patch: Partial<StockUnitDraft>) => void
}) {
  const copy = dictionary.stock
  const rate = parseStockCostRate(unit.fallback, market)
  const fallback = rate === null ? undefined : stockRateSnapshot(rate)
  const buying = preferredBuyingEstimate({
    ...history, key: unit.key, name: unit.name, pieces: unit.pieces,
    fallbackMinor: fallback?.amountMinor, fallbackSubminor: fallback?.amountSubminor,
    useFallbackCost: unit.useFallbackCost,
  })
  const currency = market.currencyCode
  const priceFields = [
    { key: 'price', label: copy.sellingPrice, required: true },
    { key: 'maxPrice', label: copy.maximumSellingPrice },
    { key: 'minPrice', label: copy.minimumSellingPrice },
  ] as const

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 items-start gap-3 lg:grid-cols-4">
        {service ? (
          <Label className="grid gap-1.5">
            {dictionary.productDetails.buyingCost} ({currency})
            <Input inputMode="decimal" value={unit.fallback} onChange={(event) => onChange({ fallback: event.target.value })} />
          </Label>
        ) : (
          <div className="space-y-1.5">
            <p className="text-sm font-medium">{dictionary.productDetails.buyingCost} ({currency})</p>
            <div className="min-h-9 py-1 text-sm tabular-nums" aria-live="polite">
              <span className="font-semibold">
                {buying ? formatStockRate(buying.amountMinor, buying.amountSubminor, market, market.locale) : '—'}
              </span>
              {buying && <p className="text-xs text-muted-foreground">{buyingPriceSourceLabel(dictionary.productDetails, buying.source)}</p>}
            </div>
          </div>
        )}
        {unit.sell && priceFields.map(({ key, label, ...field }) => (
          <Label key={key} className="grid gap-1.5">
            {label} ({currency})
            <Input inputMode="decimal" value={unit[key]} placeholder={key === 'price' ? undefined : '—'}
              onChange={(event) => onChange({ [key]: event.target.value })} {...field} />
          </Label>
        ))}
      </div>
      {!service && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Label className="grid gap-1.5">
            {copy.fallbackCostLabel} ({currency})
            <Input inputMode="decimal" value={unit.fallback} required={unit.useFallbackCost}
              onChange={(event) => onChange({ fallback: event.target.value })} />
            <span className="text-xs font-normal text-muted-foreground">{copy.buyingRatePrecision}</span>
          </Label>
          <Label className="leading-snug">
            <Checkbox checked={unit.useFallbackCost} onCheckedChange={(checked) => onChange({ useFallbackCost: checked === true })} />
            {copy.useFallbackCost}
          </Label>
        </div>
      )}
    </div>
  )
}
