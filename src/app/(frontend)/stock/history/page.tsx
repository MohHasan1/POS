import Link from 'next/link'
import { notFound } from 'next/navigation'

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
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">{dictionary.stock.history}</h1><p>{record.name}</p></div>
        <div className="flex gap-2">
          <Link href={stockHref('/stock/purchases', { person })} className={buttonVariants({ variant: 'outline' })}>{dictionary.stock.purchases}</Link>
          <Link href="/people" className={buttonVariants({ variant: 'outline' })}>{dictionary.people}</Link>
        </div>
      </header>
      <StockHistoryTable dictionary={dictionary} market={profile} rows={history.docs} showProduct />
      <StockPagination dictionary={dictionary} page={page} total={history.totalPages} href={(value) => stockHref('/stock/history', { person, page: value })} />
    </div>
  )
}
