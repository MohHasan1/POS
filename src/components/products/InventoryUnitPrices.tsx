import { TableCell, TableHead } from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { ProductBuyingEstimates } from '@/lib/product-pricing'
import { baseStockUnit, stockUnits } from '@/lib/stock'
import { formatStockRate } from '@/lib/stock-cost-rate'
import { stockUnitLabel } from '@/lib/stock-unit-definitions'
import type { Product } from '@/payload-types'

const columns = 'grid grid-cols-3 gap-2'

export function InventoryUnitPriceHeader({ dictionary, market }: { dictionary: Dictionary; market: MarketProfile }) {
  const copy = dictionary.productDetails
  return (
    <TableHead className="min-w-88 print:min-w-0">
      <div className={columns}>
        <span>{dictionary.stock.unit}</span>
        <span className="text-right">{copy.buyingPrice}
          {market.taxMode === 'saudiVat' && <span className="block font-normal">{copy.exclVat}</span>}
        </span>
        <span className="text-right">{dictionary.stock.sellingPrice}</span>
      </div>
    </TableHead>
  )
}

export function InventoryUnitPrices({ product, estimates, dictionary, market, locale }: {
  product: Product
  estimates?: ProductBuyingEstimates[string]
  dictionary: Dictionary
  market: MarketProfile
  locale: string
}) {
  const copy = dictionary.productDetails
  const money = (value: number) => formatMoney(value, market, locale)
  const sources = {
    sameUnit: copy.sameUnit, allPurchases: copy.allPurchases,
    custom: dictionary.inventoryStats.customPrice, configured: dictionary.inventoryStats.fallbackPrice,
  }
  const vat = market.taxMode === 'saudiVat'
    ? product.priceIncludesVat && product.vatCategory === 'standard' ? copy.inclVat : copy.exclVat
    : undefined
  const units = stockUnits(product).filter(({ buy, sell }) => buy || sell)
  const defaultUnit = units.find(({ sell }) => sell)?.key
  units.sort((a, b) => a.pieces - b.pieces || a.name.localeCompare(b.name, locale))
  return (
    <TableCell className="whitespace-normal tabular-nums">
      <div className="divide-y">
        {units.map(({ key, name, pieces, sell, priceMinor }) => {
          const estimate = estimates?.[key]
          const label = !product.trackStock ? copy.saleUnit : key === baseStockUnit
            ? dictionary.stock.piece : stockUnitLabel(name, pieces, dictionary.stock.pieces)
          return (
            <div key={key} className={columns + ' py-1.5 first:pt-0 last:pb-0 print:py-1'}>
              <div className="wrap-anywhere">
                {label}
                {product.trackStock && key === defaultUnit && <p className="text-muted-foreground">{dictionary.stock.defaultUnit}</p>}
              </div>
              <div className="text-right wrap-anywhere">
                {!product.trackStock ? money(product.unitCostMinor ?? 0) : estimate
                  ? formatStockRate(estimate.amountMinor, estimate.amountSubminor, market, locale) : '—'}
                {estimate && <p className="text-muted-foreground">{sources[estimate.source]}</p>}
              </div>
              <div className="text-right wrap-anywhere">
                {sell ? money(priceMinor) : '—'}
                {sell && vat && <p className="text-muted-foreground">{vat}</p>}
              </div>
            </div>
          )
        })}
      </div>
    </TableCell>
  )
}
