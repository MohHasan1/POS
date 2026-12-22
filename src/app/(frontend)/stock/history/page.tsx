import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/layout/PageHeader'
import { StockHistoryTable } from '@/components/stock/StockHistoryTable'
import { StockPagination } from '@/components/stock/StockNavigation'
import { buttonVariants } from '@/components/ui/button'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { stockHref, stockQuery } from '@/lib/stock-query'
import { getMarketContext } from '@/services/settings'
import { getStockHistory, getStockHistoryPerson } from '@/services/stock'

export default async function PersonStockHistoryPage({ searchParams }: { searchParams: Promise<{ person?: string; page?: string }> }) {
  const params = await searchParams
  await requirePosAccess('/stock/history', params)
  const { person, page } = stockQuery(params)
  if (!person) notFound()
  const [{ dictionary }, { profile }, history, record] = await Promise.all([
    getDictionary(), getMarketContext(), getStockHistory({ person, page }), getStockHistoryPerson(person),
  ])
  if (!record) notFound()
  return (
    <div className="space-y-4">
      <PageHeader
        title={dictionary.stock.history}
        description={record.name}
        navigation={
          <>
            <Link href={stockHref('/stock/purchases', { person })} className={buttonVariants({ variant: 'outline' })}>{dictionary.stock.purchases}</Link>
            <Link href="/people" className={buttonVariants({ variant: 'outline' })}>{dictionary.people}</Link>
          </>
        }
      />
      <StockHistoryTable dictionary={dictionary} market={profile} rows={history.docs} showProduct />
      <StockPagination dictionary={dictionary} page={page} total={history.totalPages} href={(value) => stockHref('/stock/history', { person, page: value })} />
    </div>
  )
}
