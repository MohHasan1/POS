import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatStockRate } from '@/lib/stock-cost-rate'
import { buyingPriceSourceLabel, type BuyingEstimate } from '@/lib/product-pricing'

import type { StockUnitDraft } from './StockUnitSettings'

type BuyingPriceFields = Pick<StockUnitDraft, 'fallback' | 'customBuyingPrice' | 'useCustomBuyingPrice'>

export function StockUnitBuyingPrices({ dictionary, market, unit, estimate, onChange }: {
  dictionary: Dictionary
  market: MarketProfile
  unit: StockUnitDraft
  estimate?: BuyingEstimate
  onChange: (patch: Partial<BuyingPriceFields>) => void
}) {
  const copy = dictionary.stock
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{dictionary.productDetails.buyingEstimate}</p>
          <p className="text-sm tabular-nums">
            {estimate ? formatStockRate(estimate.amountMinor, estimate.amountSubminor, market, market.locale) : '—'}
            {estimate && <span className="text-xs text-muted-foreground"> · {buyingPriceSourceLabel(dictionary.productDetails, estimate.source)}</span>}
          </p>
        </div>
        <Label className="grid gap-1.5">
          {copy.fallbackCostLabel} ({market.currencyCode})
          <Input id={`stock-fallback-price-${unit.key}`} inputMode="decimal" value={unit.fallback}
            onChange={(event) => onChange({ fallback: event.target.value })} />
          <span className="text-xs font-normal text-muted-foreground">{copy.buyingRatePrecision}</span>
        </Label>
      </div>
      <Label className="leading-snug">
        <Checkbox aria-label={copy.useCustomBuyingPrice} checked={unit.useCustomBuyingPrice}
          onCheckedChange={(checked) => onChange({ useCustomBuyingPrice: checked === true })} />
        {copy.useCustomBuyingPrice}
      </Label>
      {unit.useCustomBuyingPrice && (
        <Label className="grid max-w-sm gap-1.5">
          {dictionary.productDetails.customBuyingPrice} ({market.currencyCode})
          <Input id={`stock-custom-price-${unit.key}`} inputMode="decimal" value={unit.customBuyingPrice}
            onChange={(event) => onChange({ customBuyingPrice: event.target.value })} />
          <span className="text-xs font-normal text-muted-foreground">{copy.buyingRatePrecision}</span>
        </Label>
      )}
    </div>
  )
}
