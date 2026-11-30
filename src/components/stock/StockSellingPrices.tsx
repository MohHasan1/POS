import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'

import type { StockUnitDraft } from './StockUnitSettings'

export function StockSellingPrices({ dictionary, currency, units, onPriceChange }: {
  dictionary: Dictionary
  currency: string
  units: StockUnitDraft[]
  onPriceChange: (key: string, price: string) => void
}) {
  const copy = dictionary.stock
  return (
    <section className="space-y-2" aria-labelledby="stock-selling-prices">
      <h2 id="stock-selling-prices" className="font-semibold">{copy.sellingPrices}</h2>
      <div className="divide-y rounded-lg bg-muted/30">
        {units.map(({ key, name, price }) => (
          <div key={key} className="grid grid-cols-[minmax(0,1fr)_minmax(7rem,10rem)] items-center gap-2 px-3 py-2">
            <Label htmlFor={`stock-selling-price-${key}`} className="min-w-0 wrap-break-word leading-snug">
              {name}<span className="sr-only"> · {copy.sellingPrice}</span>
            </Label>
            <div className="flex items-center gap-2">
              <Input id={`stock-selling-price-${key}`} inputMode="decimal" required value={price}
                className="min-w-0 tabular-nums" onChange={(event) => onPriceChange(key, event.target.value)} />
              <span className="text-xs text-muted-foreground">{currency}</span>
            </div>
          </div>
        ))}
        {!units.length && <p className="px-3 py-2 text-sm text-muted-foreground">{copy.noSellingUnits}</p>}
      </div>
    </section>
  )
}
