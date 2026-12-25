import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { FigureHelp } from '@/components/ui/figure-help'
import { summarizeInventory, type InventoryRow } from '@/lib/inventory-stats'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'

export function InventoryValueCards({ rows, dictionary, market, numberLocale, singleProduct = false }: {
  rows: readonly InventoryRow[]
  dictionary: Dictionary
  market: MarketProfile
  numberLocale: string
  singleProduct?: boolean
}) {
  const copy = dictionary.inventoryStats
  const totals = summarizeInventory(rows)
  const money = (amount: number | null) => amount === null ? '—' : formatMoney(amount, market, numberLocale)
  const number = (value: number) => value.toLocaleString(numberLocale)
  const incomplete = totals.missingCost || totals.inconsistent
  const values = [
    ...(!singleProduct ? [
      { label: dictionary.productOverview.total, value: number(totals.productCount) },
      { label: copy.stockedProducts, value: number(totals.stockedProducts) },
    ] : []),
    { label: singleProduct ? copy.currentStock : copy.pieces, value: number(singleProduct ? rows[0]?.onHand ?? 0 : totals.pieces) },
    { label: incomplete ? copy.knownCost : copy.stockCost, value: money(totals.stockCostMinor) },
    { label: copy.sellingValue, value: money(totals.sellingValueMinor) },
    { label: copy.grossProfit, value: money(totals.grossProfitMinor) },
  ]
  return (
    <div className="space-y-3">
      <div className={`grid grid-cols-2 gap-3 ${singleProduct ? 'lg:grid-cols-4' : 'lg:grid-cols-3'}`}>
        {values.map(({ label, value }) => (
          <Card key={label}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm text-muted-foreground">
                {label}
                {label === copy.sellingValue && <FigureHelp dictionary={dictionary} label={label}>
                  <p>{copy.sellingValueHelp}</p>
                </FigureHelp>}
              </CardTitle>
            </CardHeader>
            <CardContent><p className="text-xl font-semibold tabular-nums wrap-anywhere">{value}</p></CardContent>
          </Card>
        ))}
      </div>
      {(!!incomplete || totals.sellingValueMinor === null) && (
        <p className="rounded-lg bg-muted/50 px-3 py-2 text-sm text-muted-foreground" role="status">{copy.incomplete}</p>
      )}
    </div>
  )
}
