import { ChartNoAxesCombined, Tag } from 'lucide-react'
import Link from 'next/link'

import { StockUnitEquivalents } from '@/components/stock/StockUnitEquivalents'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { InventoryRow } from '@/lib/inventory-stats'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { ProductCategorySummary } from '@/lib/product-categories'
import { stockProductHref } from '@/lib/stock'

export function InventoryProductTable({ rows, categories, offset, dictionary, market, numberLocale }: {
  rows: InventoryRow[]; categories: ProductCategorySummary[]; offset: number
  dictionary: Dictionary; market: MarketProfile; numberLocale: string
}) {
  const copy = dictionary.inventoryStats
  const names = new Map(categories.map(({ id, name }) => [id, name]))
  const money = (value: number | null) => value === null ? '—' : formatMoney(value, market, numberLocale)
  const number = (value: number) => value.toLocaleString(numberLocale)
  return (
    <Table>
      <TableHeader><TableRow>
        <TableHead className="w-12">#</TableHead>
        <TableHead>{dictionary.products}</TableHead>
        <TableHead>{dictionary.productCategories.category}</TableHead>
        <TableHead className="text-right">{copy.currentStock}</TableHead>
        <TableHead>{dictionary.status}</TableHead>
        <TableHead className="text-right">{copy.stockCost}</TableHead>
        <TableHead className="text-right">{copy.sellingValue}</TableHead>
        <TableHead className="text-right">{copy.grossProfit}</TableHead>
        <TableHead className="text-right">{dictionary.actions}</TableHead>
      </TableRow></TableHeader>
      <TableBody>
        {rows.map((row, index) => {
          const { product, level } = row
          return (
            <TableRow key={product.id}>
              <TableCell className="text-muted-foreground tabular-nums">{number(offset + index + 1)}</TableCell>
              <TableCell>
                <Link href={`/products/${encodeURIComponent(product.id)}`} title={product.nameEnglish}
                  className="block max-w-80 truncate font-medium underline underline-offset-4">{product.nameEnglish}</Link>
                <p className="text-xs text-muted-foreground">{product.sku}</p>
                {!product.active && <p className="text-xs text-muted-foreground">{dictionary.inactive}</p>}
              </TableCell>
              <TableCell>{names.get(row.category) ?? dictionary.productCategories.uncategorized}</TableCell>
              <TableCell className="text-right tabular-nums">
                {product.trackStock ? <>
                  <span>{number(row.onHand)} {dictionary.stock.pieces}</span>
                  <StockUnitEquivalents dictionary={dictionary} product={product} locale={numberLocale} />
                </> : '—'}
              </TableCell>
              <TableCell>
                <Badge variant={level === 'untracked' ? 'outline' : level === 'inStock' ? 'success' : level === 'low' ? 'warning' : 'destructive'}>
                  {level === 'untracked' ? copy.untracked : dictionary.stock[level]}
                </Badge>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {product.trackStock ? money(row.stockCostMinor) : '—'}
                {row.missingCostPieces > 0 && <p className="text-xs text-muted-foreground">
                  {copy.missingPieces.replace('{count}', number(row.missingCostPieces))}
                </p>}
                {row.inconsistent && <p className="text-xs text-destructive">{copy.checkStock}</p>}
              </TableCell>
              <TableCell className="text-right tabular-nums">{product.trackStock ? money(row.sellingValueMinor) : '—'}</TableCell>
              <TableCell className="text-right tabular-nums">{product.trackStock ? money(row.grossProfitMinor) : '—'}</TableCell>
              <TableCell>
                <div className="flex justify-end gap-1">
                  <Link href={`/products/${encodeURIComponent(product.id)}`} title={dictionary.productDetails.stats}
                    aria-label={dictionary.productDetails.stats} className={buttonVariants({ size: 'icon', variant: 'outline' })}>
                    <ChartNoAxesCombined aria-hidden="true" />
                  </Link>
                  {product.trackStock && <Link href={stockProductHref(product.id)} title={dictionary.stock.settings}
                    aria-label={dictionary.stock.settings} className={buttonVariants({ size: 'icon', variant: 'outline' })}>
                    <Tag aria-hidden="true" />
                  </Link>}
                </div>
              </TableCell>
            </TableRow>
          )
        })}
        {!rows.length && <TableEmpty colSpan={9}>{copy.empty}</TableEmpty>}
      </TableBody>
    </Table>
  )
}
