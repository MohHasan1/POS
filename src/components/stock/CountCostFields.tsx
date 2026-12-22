'use client'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatStockRate, stockRateDecimal } from '@/lib/stock-cost-rate'
import { buyingPriceSourceLabel } from '@/lib/product-pricing'
import { countPriceUnits, type CountPrice } from '@/lib/stock-count-cost'
import { stockUnitLabel } from '@/lib/stock-unit-definitions'
import type { Product } from '@/payload-types'

export function CountCostFields({ dictionary, market, product, unitKey, onUnitChange, manual, onManualChange, suggested }: {
  dictionary: Dictionary; market: MarketProfile; product: Product
  unitKey: string; onUnitChange: (key: string) => void
  manual: string; onManualChange: (value: string) => void; suggested?: CountPrice
}) {
  const copy = dictionary.stock
  const units = countPriceUnits(product)
  const label = (unit: typeof units[number]) => stockUnitLabel(unit.name, unit.pieces, copy.pieces)
  const selected = units.find(({ key }) => key === unitKey)
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="count-cost-unit">{copy.costUnit}</Label>
          <Select value={unitKey} onValueChange={(key) => { if (key) onUnitChange(key) }}>
            <SelectTrigger id="count-cost-unit" className="w-full"><SelectValue>{selected && label(selected)}</SelectValue></SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {units.map((unit) => <SelectItem key={unit.key} value={unit.key}>{label(unit)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Label className="grid gap-1.5">{market.taxMode === 'saudiVat' ? copy.existingStockUnitCostExVat : copy.manualCost}
          <Input inputMode="decimal" value={manual} onChange={(event) => onManualChange(event.target.value)}
            placeholder={suggested?.unitKey === unitKey ? stockRateDecimal(suggested.amountMinor, suggested.amountSubminor, market) : ''} />
          <span className="text-xs font-normal text-muted-foreground">{copy.buyingRatePrecision}</span>
        </Label>
      </div>
      <p className="text-xs text-muted-foreground">{suggested
        ? `${copy.suggestedCost} · ${formatStockRate(suggested.amountMinor, suggested.amountSubminor, market, market.locale)} / ${suggested.unitName} · ${suggested.source === 'manual' ? copy.manualPrice : buyingPriceSourceLabel(dictionary.productDetails, suggested.source)}`
        : copy.costNotSet}.{suggested && ' ' + copy.nextPriceHint}</p>
    </div>
  )
}
