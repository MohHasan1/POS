import type { Metadata } from 'next'
import Link from 'next/link'

import { PageHeader } from '@/components/layout/PageHeader'
import { InventoryCategoryBreakdown } from '@/components/products/InventoryCategoryBreakdown'
import { InventoryProductTable } from '@/components/products/InventoryProductTable'
import { InventoryStatsFilters } from '@/components/products/InventoryStatsFilters'
import { InventoryValueCards } from '@/components/products/InventoryValueCards'
import { ReportPrintLink } from '@/components/reports/ReportPrintPreview'
import { StockPagination } from '@/components/stock/StockNavigation'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { inventoryHref, inventoryQuery, summarizeInventory } from '@/lib/inventory-stats'
import { getDictionary } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getInventoryReport } from '@/services/inventory-stats'

export const metadata: Metadata = { title: 'Inventory Stats' }

export default async function InventoryStatsPage({ searchParams }: {
  searchParams: Promise<{ q?: string; category?: string; level?: string; sort?: string; page?: string }>
}) {
  const params = await searchParams
  await requirePosAccess('/products/stats', params)
  const filter = inventoryQuery(params)
  const [{ dictionary, locale }, report] = await Promise.all([getDictionary(), getInventoryReport(filter)])
  const { rows: matching, categories, market: profile, totalProducts } = report
  const totals = summarizeInventory(matching)
  const pageSize = 25
  const totalPages = Math.max(1, Math.ceil(matching.length / pageSize))
  const page = Math.min(filter.page, totalPages)
  const numberLocale = marketLocale(profile, locale)
  const number = (value: number) => value.toLocaleString(numberLocale)
  const copy = dictionary.inventoryStats
  return (
    <div className="space-y-5">
      <PageHeader title={copy.title} description={copy.description} navigation={<>
        <Link href="/products" className={buttonVariants({ variant: 'outline' })}>{dictionary.products}</Link>
        <Link href="/products/stats/missing-costs" className={buttonVariants({ variant: 'outline' })}>{dictionary.stock.fixMissingCosts}</Link>
        <Link href="/products/categories" className={buttonVariants({ variant: 'outline' })}>{dictionary.productCategories.title}</Link>
        <ReportPrintLink href={inventoryHref(filter, true)} dictionary={dictionary} />
      </>} />
      <InventoryStatsFilters key={JSON.stringify(filter)} dictionary={dictionary} categories={categories} filter={filter} />
      <InventoryValueCards rows={matching} dictionary={dictionary} market={profile} numberLocale={numberLocale} />
      <div className="flex flex-wrap gap-2">
        <Link href={inventoryHref({ ...filter, level: 'low', page: 1 })}><Badge variant="warning">{dictionary.stock.low} · {number(totals.low)}</Badge></Link>
        <Link href={inventoryHref({ ...filter, level: 'zero', page: 1 })}><Badge variant="outline">{dictionary.stock.zero} · {number(totals.zero)}</Badge></Link>
        <Link href={inventoryHref({ ...filter, level: 'negative', page: 1 })}><Badge variant="destructive">{dictionary.stock.negative} · {number(totals.negative)}</Badge></Link>
        <Link href={inventoryHref({ ...filter, level: 'missingCost', page: 1 })}><Badge variant="outline">{copy.missingCost} · {number(matching.filter((row) => row.missingCostPieces || row.inconsistent).length)}</Badge></Link>
      </div>
      <InventoryCategoryBreakdown rows={matching} categories={categories} filter={filter}
        dictionary={dictionary} market={profile} numberLocale={numberLocale} />
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{copy.productBreakdown}</h2>
          <p className="text-sm text-muted-foreground">{dictionary.productOverview.matching.replace('{count}', number(matching.length)).replace('{total}', number(totalProducts))}</p>
        </div>
        <InventoryProductTable rows={matching.slice((page - 1) * pageSize, page * pageSize)} offset={(page - 1) * pageSize}
          categories={categories} dictionary={dictionary} market={profile} numberLocale={numberLocale} />
        <StockPagination dictionary={dictionary} page={page} total={totalPages} href={(value) => inventoryHref({ ...filter, page: value })} />
      </section>
    </div>
  )
}
