import { ProfessionalReportLayout, ProfessionalReportMetrics } from '@/components/reports/ProfessionalReportLayout'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { inventoryByCategory, inventoryFilterLabels, summarizeInventory } from '@/lib/inventory-stats'
import type { Dictionary, Locale } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { allCategories } from '@/lib/product-categories'
import type { getInventoryReport } from '@/services/inventory-stats'
import { InventoryProductTable } from './InventoryProductTable'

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
  const incomplete = totals.needsReview > 0
  const matching = dictionary.productOverview.matching.replace('{count}', number(rows.length)).replace('{total}', number(report.totalProducts))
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
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs tabular-nums">
            <span>{dictionary.stock.low} · {number(totals.low)}</span>
            <span>{dictionary.stock.zero} · {number(totals.zero)}</span>
            <span>{dictionary.stock.negative} · {number(totals.negative)}</span>
            <span>{copy.missingCost} · {number(totals.needsReview)}</span>
          </div>
          <p className="text-xs text-muted-foreground">{market.taxMode === 'saudiVat' ? copy.valuationHelp : copy.valuationHelpNoVat}</p>
          {(incomplete || totals.sellingValueMinor === null) && <p className="text-xs font-medium">{copy.incomplete}</p>}
        </section>
        <section className="professional-report-section">
          <h2 className="mb-2 text-base font-bold">{copy.categoryBreakdown}</h2>
          <Table className="report-detail-table" aria-label={copy.categoryBreakdown}>
            <TableHeader><TableRow>
              <TableHead className="w-[21%]">{dictionary.productCategories.category}</TableHead>
              <TableHead className="w-[10%] text-right">{dictionary.products}</TableHead>
              <TableHead className="w-[11%] text-right">{copy.pieces}</TableHead>
              <TableHead className="text-right">{copy.stockCost}</TableHead>
              <TableHead className="w-[13%] text-right">{copy.costShare}</TableHead>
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
                  <TableCell className="text-right">{group.costShare.toFixed(1)}%</TableCell>
                  <TableCell className="text-right">{money(group.sellingValueMinor)}</TableCell>
                  <TableCell className="text-right">{money(group.grossProfitMinor)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
        <section className="professional-report-section">
          <h2 className="mb-2 flex items-baseline justify-between gap-3 text-base font-bold">
            {copy.productBreakdown}
            <span className="text-xs font-normal text-muted-foreground">{matching}</span>
          </h2>
          <InventoryProductTable print rows={rows} categories={categories} buyingEstimates={report.buyingEstimates}
            offset={0} dictionary={dictionary} market={market} numberLocale={displayLocale} />
        </section>
      </>}
    </ProfessionalReportLayout>
  )
}
