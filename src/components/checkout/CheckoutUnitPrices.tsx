import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { ProductStockUnit } from '@/lib/stock'

export function sellingPriceLabel(dictionary: Dictionary, showsVat: boolean, includesVat: boolean, label = dictionary.productDetails.selling) {
  const copy = dictionary.productDetails
  return showsVat ? `${label} · ${includesVat ? copy.inclVat : copy.exclVat}` : label
}

export function CheckoutUnitPrices({ buying, unit, dictionary, includesVat, market, moneyLocale }: {
  buying?: { amountMinor: number }
  unit: Pick<ProductStockUnit, 'priceMinor' | 'minSellingPriceMinor' | 'maxSellingPriceMinor'>
  dictionary: Dictionary
  includesVat: boolean
  market: MarketProfile
  moneyLocale: string
}) {
  const copy = dictionary.productDetails
  const vat = market.taxMode === 'saudiVat'
  const money = (minor?: number | null) => minor == null ? '—' : formatMoney(minor, market, moneyLocale)
  const prices = [
    { label: copy.buying, description: vat ? copy.buyingCostExVat : copy.buyingCost,
      value: money(buying?.amountMinor) },
    { label: copy.selling, description: sellingPriceLabel(dictionary, vat, includesVat), value: money(unit.priceMinor) },
    { label: dictionary.stock.maxPrice, description: sellingPriceLabel(dictionary, vat, includesVat, dictionary.stock.maximumSellingPrice),
      value: money(unit.maxSellingPriceMinor) },
    { label: dictionary.stock.minPrice, description: sellingPriceLabel(dictionary, vat, includesVat, dictionary.stock.minimumSellingPrice),
      value: money(unit.minSellingPriceMinor) },
  ]

  return (
    <span className="@container block w-full min-w-0 text-xs tabular-nums">
      <span className="grid grid-cols-2 gap-x-3 gap-y-1 @min-[19rem]:grid-cols-4">
        {prices.map(({ label, description, value }) => (
          <span key={label} title={description} className="min-w-0">
            <span className="block text-muted-foreground"><span className="sr-only">{description}</span>
              <span aria-hidden="true">{label}</span>
            </span>
            <span className="block font-medium [overflow-wrap:anywhere]">{value}</span>
          </span>
        ))}
      </span>
    </span>
  )
}
