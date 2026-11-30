import { TableCell } from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { ProductSummary } from '@/lib/pos-types'
import type { ProductBuyingEstimates } from '@/lib/product-pricing'
import { stockUnits } from '@/lib/stock'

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
          {units.map(({ key, name, priceMinor }) => (
            <div key={key}>
              <p className="tabular-nums">{money(priceMinor)}</p>
              <p className="text-xs text-muted-foreground">{name}</p>
            </div>
          ))}
        </div>
      </TableCell>
      <TableCell>
        <div className="space-y-2">
          {units.map(({ key, name }) => {
            const estimate = estimates?.[key]
            return (
              <div key={key}>
                <p className="tabular-nums">{estimate ? money(estimate.amountMinor) : '—'}</p>
                <p className="text-xs text-muted-foreground">
                  {name} · {estimate ? copy[estimate.source === 'configured' ? 'fallbackBuyingCost' : estimate.source] : copy.noPurchases}
                </p>
              </div>
            )
          })}
        </div>
      </TableCell>
    </>
  )
}
