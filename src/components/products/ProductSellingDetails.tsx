import Link from 'next/link'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDate } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { RecentProductSale, SellingUnitPrices } from '@/lib/product-pricing'
import { stockUnits } from '@/lib/stock'
import { stockUnitLabel } from '@/lib/stock-unit-definitions'
import type { Product } from '@/payload-types'

export function ProductSellingDetails({ product, units, recent, dictionary, market, locale }: {
  product: Product
  units: SellingUnitPrices[]
  recent: RecentProductSale[]
  dictionary: Dictionary
  market: MarketProfile
  locale: string
}) {
  const copy = dictionary.productDetails
  const saleUnits = stockUnits(product).filter(({ sell }) => sell)
  const unrecorded = product.trackStock ? copy.unitNotRecorded : copy.saleUnit
  const money = (minor: number) => formatMoney(minor, market, locale)
  const quantity = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 })
  const showsVat = market.taxMode === 'saudiVat'
  const currentPriceLabel = showsVat
    ? product.priceIncludesVat && product.vatCategory === 'standard'
      ? copy.currentPriceIncVat
      : copy.currentPriceExVat
    : copy.currentPrice

  return (
    <Card>
      <CardHeader><CardTitle>{copy.selling}</CardTitle></CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-2">
          <h3 className="text-sm font-medium">{currentPriceLabel}</h3>
          <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {saleUnits.map(({ key, name, pieces, priceMinor }) => (
              <div key={key} className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-md bg-muted/50 px-3 py-2">
                <dt className="text-sm text-muted-foreground">{product.trackStock ? stockUnitLabel(name, pieces, dictionary.stock.pieces) : copy.saleUnit}</dt>
                <dd className="text-sm font-medium tabular-nums">{money(priceMinor)}</dd>
              </div>
            ))}
          </dl>
        </div>
        {units.length ? (
          <>
            <div className="space-y-2">
              <h3 className="text-sm font-medium">{showsVat ? copy.realizedPriceExVat : copy.realizedPrice}</h3>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{dictionary.stock.unit}</TableHead>
                    <TableHead className="text-right">{copy.quantitySold}</TableHead>
                    <TableHead className="text-right">{copy.lowest}</TableHead>
                    <TableHead className="text-right">{copy.highest}</TableHead>
                    <TableHead className="text-right">{copy.average}</TableHead>
                    <TableHead className="text-right">{dictionary.netSales}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {units.map(({ key, name, piecesPerUnit, quantityMilliunits, minMinor, maxMinor, averageMinor, netMinor }) => (
                    <TableRow key={key}>
                      <TableCell className="font-medium">{name ? stockUnitLabel(name, piecesPerUnit ?? 1, dictionary.stock.pieces) : unrecorded}</TableCell>
                      <TableCell className="text-right tabular-nums">{quantity.format(quantityMilliunits / 1_000)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(minMinor)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(maxMinor)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(averageMinor)}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{money(netMinor)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-medium">{copy.recentSales}</h3>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{dictionary.date}</TableHead>
                    <TableHead>{dictionary.invoiceNumber}</TableHead>
                    <TableHead>{dictionary.stock.unit}</TableHead>
                    <TableHead className="text-right">{dictionary.quantity}</TableHead>
                    <TableHead className="text-right">{dictionary.netSales}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recent.map(({ id, invoiceId, creditNoteId, invoiceNumber, issuedAt, unitName, piecesPerUnit, quantityMilliunits, netMinor }) => (
                    <TableRow key={id}>
                      <TableCell>{formatMarketDate(issuedAt, market, locale)}</TableCell>
                      <TableCell>
                        <Link href={creditNoteId ? `/credit-notes/${creditNoteId}` : `/invoices/${encodeURIComponent(invoiceId)}`} className="font-medium underline-offset-4 hover:underline">
                          {invoiceNumber}
                        </Link>
                      </TableCell>
                      <TableCell>{unitName ? stockUnitLabel(unitName, piecesPerUnit ?? 1, dictionary.stock.pieces) : unrecorded}</TableCell>
                      <TableCell className="text-right tabular-nums">{quantity.format(quantityMilliunits / 1_000)}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(netMinor)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        ) : <p className="text-sm text-muted-foreground">{copy.noSales}</p>}
      </CardContent>
    </Card>
  )
}
