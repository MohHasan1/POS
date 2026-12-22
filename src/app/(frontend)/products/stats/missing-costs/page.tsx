import Link from 'next/link'
import { z } from 'zod'
import { PageHeader } from '@/components/layout/PageHeader'
import { MissingCountCostsTable } from '@/components/stock/MissingCountCostsTable'
import { StockPagination } from '@/components/stock/StockNavigation'
import { buttonVariants } from '@/components/ui/button'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { stockQuery } from '@/lib/stock-query'
import { getMarketContext } from '@/services/settings'
import { getMissingCountCosts } from '@/services/stock-count-cost'

export default async function MissingCountCostsPage({ searchParams }: {
  searchParams: Promise<{ product?: string; page?: string }>
}) {
  const query = await searchParams
  const path = '/products/stats/missing-costs'
  await requirePosAccess(path, query)
  const { page } = stockQuery(query)
  const product = z.uuid().safeParse(query.product).data
  const [{ dictionary }, { profile }, report] = await Promise.all([
    getDictionary(), getMarketContext(), getMissingCountCosts(page, product),
  ])
  return (
    <div className="space-y-5">
      <PageHeader title={dictionary.stock.fixMissingCosts} description={dictionary.stock.missingCostsHint} navigation={<>
        {product && <Link href={`/stock/products/${product}`} className={buttonVariants({ variant: 'outline' })}>{dictionary.stock.title}</Link>}
        <Link href="/products/stats" className={buttonVariants({ variant: 'outline' })}>{dictionary.inventoryStats.title}</Link>
      </>} />
      <MissingCountCostsTable key={report.rows.map(({ lot }) => lot.id + ':' + lot.remainingPieces).join(',')}
        rows={report.rows} dictionary={dictionary} market={profile} />
      <StockPagination dictionary={dictionary} page={page} total={report.totalPages}
        href={(value) => path + '?' + new URLSearchParams({ page: String(value), ...(product && { product }) })} />
    </div>
  )
}
