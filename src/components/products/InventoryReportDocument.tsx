import { ProfessionalReportLayout, ProfessionalReportMetrics } from '@/components/reports/ProfessionalReportLayout'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { inventoryByCategory, inventoryFilterLabels, summarizeInventory, type InventoryRow } from '@/lib/inventory-stats'
import type { Dictionary, Locale } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { allCategories } from '@/lib/product-categories'
import type { getInventoryReport } from '@/services/inventory-stats'

type InventoryReport = Awaited<ReturnType<typeof getInventoryReport>>

export function InventoryReportDocument({ report, dictionary, locale }: {
  report: InventoryReport
  dictionary: Dictionary
  locale: Locale
}) {
  const { rows, categories, filter, market } = report
  const displayLocale = marketLocale(market, locale)
  const copy = dictionary.inventoryStats
  const { levelLabels, sortLabels } = inventoryFilterLabels(dictionary)
  const names = new Map(categories.map(({ id, name }) => [id, name]))
  const categoryName = (id: string) => names.get(id) ?? dictionary.productCategories.uncategorized
  const filterLabels = [
    filter.search && `${dictionary.search} “${filter.search}”`,
    filter.category === allCategories ? dictionary.productCategories.all : categoryName(filter.category),
    levelLabels[filter.level],
    sortLabels[filter.sort],
  ].filter(Boolean).join(' · ')
  const totals = summarizeInventory(rows)
  const groups = inventoryByCategory(rows)
  const number = (value: number) => value.toLocaleString(displayLocale)
  const money = (value: number | null) => value === null ? '—' : formatMoney(value, market, displayLocale)
  const incomplete = totals.missingCost || totals.inconsistent
  const metrics = [
    [dictionary.productOverview.total, number(totals.productCount)],
    [copy.stockedProducts, number(totals.stockedProducts)],
    [copy.pieces, number(totals.pieces)],
    [incomplete ? copy.knownCost : copy.stockCost, money(totals.stockCostMinor)],
    [copy.sellingValue, money(totals.sellingValueMinor)],
    [copy.grossProfit, money(totals.grossProfitMinor)],
  ] as const

  return (
    <ProfessionalReportLayout dictionary={dictionary} displayLocale={displayLocale} report={report}
      title={copy.title} headerDetail={filterLabels}>
      {!rows.length ? <p>{copy.empty}</p> : <>
        <section className="space-y-2 report-avoid-break">
          <ProfessionalReportMetrics title={dictionary.reportSummary} columns={3} items={metrics} />
          <p className="text-xs text-muted-foreground">{copy.valuationHelp}</p>
          {!!incomplete && <p className="text-xs font-medium">{copy.incomplete}</p>}
        </section>
        <section className="professional-report-section">
          <h2 className="mb-2 text-base font-bold">{copy.categoryBreakdown}</h2>
          <Table className="report-detail-table" aria-label={copy.categoryBreakdown}>
            <TableHeader><TableRow>
              <TableHead className="w-[28%]">{dictionary.productCategories.category}</TableHead>
              <TableHead className="w-[10%] text-right">{dictionary.products}</TableHead>
              <TableHead className="w-[11%] text-right">{copy.pieces}</TableHead>
              <TableHead className="text-right">{copy.stockCost}</TableHead>
              <TableHead className="text-right">{copy.sellingValue}</TableHead>
              <TableHead className="text-right">{copy.grossProfit}</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {groups.map((group) => (
                <TableRow key={group.category} className="tabular-nums">
                  <TableCell className="font-medium">{categoryName(group.category)}</TableCell>
                  <TableCell className="text-right">{number(group.productCount)}</TableCell>
                  <TableCell className="text-right">{number(group.pieces)}</TableCell>
                  <TableCell className="text-right">
                    {money(group.stockCostMinor)}
                    {!!(group.missingCost || group.inconsistent) && <p className="text-muted-foreground">{copy.knownCost}</p>}
                  </TableCell>
                  <TableCell className="text-right">{money(group.sellingValueMinor)}</TableCell>
                  <TableCell className="text-right">{money(group.grossProfitMinor)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
        <section className="professional-report-section">
          <h2 className="mb-2 text-base font-bold">{copy.productBreakdown}</h2>
          <Table className="report-detail-table" aria-label={copy.productBreakdown}>
            <TableHeader><TableRow>
              <TableHead className="w-[24%]">{dictionary.products} / {dictionary.sku}</TableHead>
              <TableHead className="w-[13%]">{dictionary.productCategories.category}</TableHead>
              <TableHead className="w-[10%] text-right">{dictionary.stock.pieces}</TableHead>
              <TableHead className="w-[11%]">{dictionary.status}</TableHead>
              <TableHead className="text-right">{copy.stockCost}</TableHead>
              <TableHead className="text-right">{copy.sellingValue}</TableHead>
              <TableHead className="text-right">{copy.grossProfit}</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {rows.map((row) => <InventoryProductPrintRow key={row.product.id} row={row}
                category={categoryName(row.category)} dictionary={dictionary} number={number} money={money} />)}
            </TableBody>
          </Table>
        </section>
      </>}
    </ProfessionalReportLayout>
  )
}

function InventoryProductPrintRow({ row, category, dictionary, number, money }: {
  row: InventoryRow
  category: string
  dictionary: Dictionary
  number: (value: number) => string
  money: (value: number | null) => string
}) {
  const { product, level } = row
  const copy = dictionary.inventoryStats
  const value = (amount: number | null) => product.trackStock ? money(amount) : '—'
  return (
    <TableRow className="tabular-nums">
      <TableCell>
        <p className="font-medium">{product.nameEnglish}</p>
        {product.sku && <p className="text-muted-foreground">{product.sku}</p>}
        {!product.active && <p>{dictionary.inactive}</p>}
      </TableCell>
      <TableCell>{category}</TableCell>
      <TableCell className="text-right font-medium">{product.trackStock ? number(row.onHand) : '—'}</TableCell>
      <TableCell>{level === 'untracked' ? copy.untracked : dictionary.stock[level]}</TableCell>
      <TableCell className="text-right">
        {value(row.stockCostMinor)}
        {row.missingCostPieces > 0 && <p className="text-muted-foreground">
          {copy.missingPieces.replace('{count}', number(row.missingCostPieces))}
        </p>}
        {row.inconsistent && <p>{copy.checkStock}</p>}
      </TableCell>
      <TableCell className="text-right">{value(row.sellingValueMinor)}</TableCell>
      <TableCell className="text-right">{value(row.grossProfitMinor)}</TableCell>
    </TableRow>
  )
}
