import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatStockRate } from '@/lib/stock-cost-rate'
import { formatMoney } from '@/lib/money'
import { buyingPriceSourceLabel, preferredBuyingEstimate, type BuyingUnitPrices, type PurchasePricePoint } from '@/lib/product-pricing'

import { ProductBuyingChart } from './ProductBuyingChart'
import { ProductRecentPurchases } from './ProductRecentPurchases'

export function ProductBuyingDetails({ units, chart, dictionary, market, locale }: {
  units: BuyingUnitPrices[]
  chart: Record<string, PurchasePricePoint[]>
  dictionary: Dictionary
  market: MarketProfile
  locale: string
}) {
  const copy = dictionary.productDetails
  const money = (minor?: number) => minor === undefined ? '—' : formatMoney(minor, market, locale)
  const count = new Intl.NumberFormat(locale)
  const hasPurchases = units.some(({ observed }) => observed)
  const hasBuyingPrice = units.some((unit) => preferredBuyingEstimate(unit) !== undefined)

  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.buying}</CardTitle>
        {hasPurchases && (
          <CardDescription>
            {market.taxMode === 'saudiVat' && <span className="block">{copy.buyingCostExVat}</span>}
            {copy.buyingEstimateHelp}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-6">
        {(hasPurchases || hasBuyingPrice) && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{dictionary.stock.unit}</TableHead>
                <TableHead className="text-right">{copy.buyingPrice}</TableHead>
                {hasPurchases && (
                  <>
                    <TableHead className="text-right">{copy.lowest}</TableHead>
                    <TableHead className="text-right">{copy.highest}</TableHead>
                    <TableHead className="text-right">{copy.buyingEstimate} · {copy.sameUnit}</TableHead>
                    <TableHead className="text-right">{copy.buyingEstimate} · {copy.allPurchases}</TableHead>
                  </>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {units.map((unit) => {
                const { key, name, pieces, observed, allPurchasesMinor } = unit
                const buyingPrice = preferredBuyingEstimate(unit)
                return (
                  <TableRow key={key}>
                    <TableCell className="font-medium">
                      {name}
                      <span className="block text-xs font-normal text-muted-foreground">
                        {count.format(pieces)} · {dictionary.stock.pieces}
                      </span>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {buyingPrice ? formatStockRate(buyingPrice.amountMinor, buyingPrice.amountSubminor, market, locale) : '—'}
                      {buyingPrice && <span className="block text-xs font-normal text-muted-foreground">{buyingPriceSourceLabel(copy, buyingPrice.source)}</span>}
                    </TableCell>
                    {hasPurchases && (
                      <>
                        <TableCell className="text-right tabular-nums">{money(observed?.minMinor)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(observed?.maxMinor)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(observed?.averageMinor)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(allPurchasesMinor)}</TableCell>
                      </>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
        {hasPurchases ? (
          <>
            <ProductRecentPurchases units={units} chart={chart} dictionary={dictionary} market={market} locale={locale} />
            <ProductBuyingChart units={units} chart={chart} dictionary={dictionary} market={market} locale={locale} />
          </>
        ) : <p className="text-sm text-muted-foreground">{copy.noPurchases}</p>}
      </CardContent>
    </Card>
  )
}
