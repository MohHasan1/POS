import Link from 'next/link'

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDate } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { BuyingUnitPrices, PurchasePricePoint } from '@/lib/product-pricing'

export function ProductRecentPurchases({ units, chart, dictionary, market, locale }: {
  units: BuyingUnitPrices[]
  chart: Record<string, PurchasePricePoint[]>
  dictionary: Dictionary
  market: MarketProfile
  locale: string
}) {
  const copy = dictionary.productDetails
  const quantity = new Intl.NumberFormat(locale)
  const recent = units.flatMap((unit) => (chart[unit.key] ?? []).map((point) => ({ ...point, unit })))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
    .slice(0, 10)

  return (
    <section aria-labelledby="recent-product-purchases" className="space-y-2">
      <h3 id="recent-product-purchases" className="text-sm font-medium">{copy.recentPurchases}</h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{dictionary.date}</TableHead>
            <TableHead>{dictionary.stock.purchase}</TableHead>
            <TableHead>{dictionary.stock.unit}</TableHead>
            <TableHead className="text-right">{dictionary.quantity}</TableHead>
            <TableHead className="text-right">{dictionary.stock.unitPrice}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {recent.map(({ id, purchaseId, date, number, unit, quantity: unitsBought, priceMinor }) => (
            <TableRow key={id}>
              <TableCell>{formatMarketDate(date, market, locale)}</TableCell>
              <TableCell>
                <Link href={`/stock/purchases/${encodeURIComponent(purchaseId)}`} className="font-medium underline-offset-4 hover:underline">
                  {number}
                </Link>
              </TableCell>
              <TableCell>{unit.name} · {quantity.format(unit.pieces)} {dictionary.stock.pieces}</TableCell>
              <TableCell className="text-right tabular-nums">{quantity.format(unitsBought)}</TableCell>
              <TableCell className="text-right tabular-nums">{formatMoney(priceMinor, market, locale)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}
