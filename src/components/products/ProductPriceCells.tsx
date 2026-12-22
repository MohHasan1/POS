import { TableCell } from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatStockRate } from '@/lib/stock-cost-rate'
import { formatMoney } from '@/lib/money'
import type { ProductSummary } from '@/lib/pos-types'
import { buyingPriceSourceLabel, type ProductBuyingEstimates } from '@/lib/product-pricing'
import { stockUnits } from '@/lib/stock'
import { stockUnitLabel } from '@/lib/stock-unit-definitions'

export function ProductPriceCells({ product, estimates, market, dictionary }: {
  product: ProductSummary
  estimates?: ProductBuyingEstimates[string]
  market: MarketProfile
  dictionary: Dictionary
}) {
  const copy = dictionary.productDetails
  const money = (amount: number) => formatMoney(amount, market)
  if (!product.trackStock) {
    return (
      <>
        <TableCell>{money(product.priceMinor)}</TableCell>
        <TableCell>{money(product.unitCostMinor ?? 0)}</TableCell>
      </>
    )
  }

  const units = stockUnits(product).filter(({ sell }) => sell)
  return (
    <>
      <TableCell>
        <div className="space-y-2">
          {units.map(({ key, name, pieces, priceMinor }) => (
            <div key={key}>
              <p className="tabular-nums">{money(priceMinor)}</p>
              <p className="text-xs text-muted-foreground">{stockUnitLabel(name, pieces, dictionary.stock.pieces)}</p>
            </div>
          ))}
        </div>
      </TableCell>
      <TableCell>
        <div className="space-y-2">
          {units.map(({ key, name, pieces }) => {
            const estimate = estimates?.[key]
            return (
              <div key={key}>
                <p className="tabular-nums">{estimate ? formatStockRate(estimate.amountMinor, estimate.amountSubminor, market, market.locale) : '—'}</p>
                <p className="text-xs text-muted-foreground">
                  {stockUnitLabel(name, pieces, dictionary.stock.pieces)}{estimate && ` · ${buyingPriceSourceLabel(copy, estimate.source)}`}
                </p>
              </div>
            )
          })}
        </div>
      </TableCell>
    </>
  )
}
