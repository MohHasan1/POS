import type { Metadata } from 'next'
import Link from 'next/link'
import { PackagePlus } from 'lucide-react'

import { StockFilter } from '@/components/stock/StockFilter'
import { StockNavigation, StockPagination } from '@/components/stock/StockNavigation'
import { StockPurchasesTable } from '@/components/stock/StockPurchasesTable'
import { buttonVariants } from '@/components/ui/button'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { stockHref, stockQuery } from '@/lib/stock-query'
import { getStockPurchaseBalances, getStockPurchases } from '@/services/stock'

export const metadata: Metadata = { title: 'Stock purchases' }

export default async function PurchasesPage({ searchParams }: {
  searchParams: Promise<{ q?: string; person?: string; page?: string }>
}) {
  const params = await searchParams
  await requirePosAccess('/stock/purchases', params)
  const filter = stockQuery(params)
  const [{ dictionary, locale }, records] = await Promise.all([getDictionary(), getStockPurchases(filter)])
  const balances = await getStockPurchaseBalances(records.docs)
  const copy = dictionary.stock
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{copy.purchases}</h1>
        <Link href="/stock/restock" className={buttonVariants({ variant: 'success' })}><PackagePlus />{copy.restock}</Link>
      </header>
      <StockNavigation dictionary={dictionary} active="purchases" />
      <StockFilter key={filter.search} dictionary={dictionary} path="/stock/purchases" search={filter.search} person={filter.person} />
      <StockPurchasesTable records={records.docs} balances={balances} dictionary={dictionary} locale={locale} />
      <StockPagination dictionary={dictionary} page={filter.page} total={records.totalPages} href={(page) => stockHref('/stock/purchases', { ...filter, page })} />
    </div>
  )
}
