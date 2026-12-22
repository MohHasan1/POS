import Link from 'next/link'

import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { inventoryByCategory, inventoryHref, type InventoryFilter, type InventoryRow } from '@/lib/inventory-stats'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { ProductCategorySummary } from '@/lib/product-categories'

export function InventoryCategoryBreakdown({ rows, categories, filter, dictionary, market, numberLocale }: {
  rows: InventoryRow[]
  categories: ProductCategorySummary[]
  filter: InventoryFilter
  dictionary: Dictionary
  market: MarketProfile
  numberLocale: string
}) {
  const copy = dictionary.inventoryStats
  const groups = inventoryByCategory(rows)
  const total = groups.reduce((sum, group) => sum + group.stockCostMinor, 0)
  const money = (value: number | null) => value === null ? '—' : formatMoney(value, market, numberLocale)
  const number = (value: number) => value.toLocaleString(numberLocale)
  const names = new Map(categories.map(({ id, name }) => [id, name]))

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{copy.categoryBreakdown}</h2>
      <Table>
        <TableHeader><TableRow>
          <TableHead>{dictionary.productCategories.category}</TableHead>
          <TableHead className="text-right">{dictionary.products}</TableHead>
          <TableHead className="text-right">{copy.pieces}</TableHead>
          <TableHead className="text-right">{copy.stockCost}</TableHead>
          <TableHead className="min-w-32">{copy.costShare}</TableHead>
          <TableHead className="text-right">{copy.sellingValue}</TableHead>
          <TableHead className="text-right">{copy.grossProfit}</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {groups.map((group) => {
            const share = total ? group.stockCostMinor / total * 100 : 0
            return (
              <TableRow key={group.category}>
                <TableCell><Link href={inventoryHref({ ...filter, category: group.category, page: 1 })}
                  className="font-medium underline underline-offset-4">{names.get(group.category) ?? dictionary.productCategories.uncategorized}</Link></TableCell>
                <TableCell className="text-right tabular-nums">{number(group.productCount)}</TableCell>
                <TableCell className="text-right tabular-nums">{number(group.pieces)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {money(group.stockCostMinor)}
                  {!!(group.missingCost || group.inconsistent) && <p className="text-xs text-muted-foreground">{copy.knownCost}</p>}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <div className="h-2 w-24 rounded-full bg-muted" aria-hidden="true">
                      <div className="h-full rounded-full bg-primary/70" style={{ width: `${share}%` }} />
                    </div>
                    <span className="text-xs tabular-nums text-muted-foreground">{share.toFixed(1)}%</span>
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">{money(group.sellingValueMinor)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(group.grossProfitMinor)}</TableCell>
              </TableRow>
            )
          })}
          {!groups.length && <TableEmpty colSpan={7}>{copy.empty}</TableEmpty>}
        </TableBody>
      </Table>
    </section>
  )
}
