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
import type { ProductBuyingEstimates } from '@/lib/product-pricing'
import { stockProductHref } from '@/lib/stock'
import { InventoryUnitPriceHeader, InventoryUnitPrices } from './InventoryUnitPrices'

export function InventoryProductTable({ rows, categories, buyingEstimates, offset, dictionary, market, numberLocale, print = false }: {
  rows: InventoryRow[]; categories: ProductCategorySummary[]; offset: number
  buyingEstimates: ProductBuyingEstimates
  dictionary: Dictionary; market: MarketProfile; numberLocale: string
  print?: boolean
}) {
  const copy = dictionary.inventoryStats
  const valueColumn = print ? 'w-[10%] text-right' : 'text-right'
  const names = new Map(categories.map(({ id, name }) => [id, name]))
  const money = (value: number | null) => value === null ? '—' : formatMoney(value, market, numberLocale)
  const number = (value: number) => value.toLocaleString(numberLocale)
  return (
    <Table aria-label={copy.productBreakdown} className={print ? 'report-detail-table' : undefined}>
      <TableHeader><TableRow>
        <TableHead className={print ? 'w-[4%]' : 'w-12'} aria-label={dictionary.productOverview.rowNumber}>#</TableHead>
        <TableHead className={print ? 'w-[18%]' : undefined}>{dictionary.products}
          {print && <span className="block font-normal">{dictionary.sku} · {dictionary.productCategories.category}</span>}
        </TableHead>
        {!print && <TableHead>{dictionary.productCategories.category}</TableHead>}
        <TableHead className={print ? 'w-[14%] text-right' : 'text-right'}>{copy.currentStock}</TableHead>
        {!print && <TableHead>{dictionary.status}</TableHead>}
        <InventoryUnitPriceHeader dictionary={dictionary} market={market} />
        <TableHead className={valueColumn}>{copy.stockCost}</TableHead>
        <TableHead className={valueColumn}>{copy.sellingValue}</TableHead>
        <TableHead className={valueColumn}>{copy.grossProfit}</TableHead>
        {!print && <TableHead className="text-right">{dictionary.actions}</TableHead>}
      </TableRow></TableHeader>
      <TableBody>
        {rows.map((row, index) => {
          const { product, level } = row
          const category = names.get(row.category) ?? dictionary.productCategories.uncategorized
          const status = level === 'untracked' ? copy.untracked : dictionary.stock[level]
          return (
            <TableRow key={product.id}>
              <TableCell className="text-muted-foreground tabular-nums">{number(offset + index + 1)}</TableCell>
              <TableCell>
                {print ? <p className="font-medium">{product.nameEnglish}</p> : (
                  <Link href={`/products/${encodeURIComponent(product.id)}`} title={product.nameEnglish}
                    className="block max-w-80 truncate font-medium underline underline-offset-4">{product.nameEnglish}</Link>
                )}
                <div className="text-xs text-muted-foreground print:text-[8pt]">
                  {product.sku && <p>{product.sku}</p>}
                  {print && <p>{category}</p>}
                  {!product.active && <p>{dictionary.inactive}</p>}
                </div>
              </TableCell>
              {!print && <TableCell>{category}</TableCell>}
              <TableCell className="text-right tabular-nums">
                {product.trackStock ? <>
                  <span>{number(row.onHand)} {dictionary.stock.pieces}</span>
                  <StockUnitEquivalents dictionary={dictionary} product={product} locale={numberLocale} className="print:text-[8pt]" />
                </> : '—'}
                {print && <p className="mt-1 font-medium">{status}</p>}
              </TableCell>
              {!print && <TableCell>
                <Badge variant={level === 'untracked' ? 'outline' : level === 'inStock' ? 'success' : level === 'low' ? 'warning' : 'destructive'}>
                  {status}
                </Badge>
              </TableCell>}
              <InventoryUnitPrices product={product} estimates={buyingEstimates[product.id]} dictionary={dictionary}
                market={market} locale={numberLocale} />
              <TableCell className="text-right tabular-nums">
                {product.trackStock ? money(row.stockCostMinor) : '—'}
                {row.missingCostPieces > 0 && <p className="text-xs text-muted-foreground print:text-[8pt]">
                  {copy.missingPieces.replace('{count}', number(row.missingCostPieces))}
                </p>}
                {row.inconsistent && <p className="text-xs text-destructive print:text-[8pt] print:text-black">{copy.checkStock}</p>}
              </TableCell>
              <TableCell className="text-right tabular-nums">{product.trackStock ? money(row.sellingValueMinor) : '—'}</TableCell>
              <TableCell className="text-right tabular-nums">{product.trackStock ? money(row.grossProfitMinor) : '—'}</TableCell>
              {!print && <TableCell>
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
              </TableCell>}
            </TableRow>
          )
        })}
        {!rows.length && <TableEmpty colSpan={print ? 7 : 10}>{copy.empty}</TableEmpty>}
      </TableBody>
    </Table>
  )
}
