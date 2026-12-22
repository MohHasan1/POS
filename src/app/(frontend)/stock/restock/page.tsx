import type { Metadata } from 'next'
import Link from 'next/link'

import { PageHeader } from '@/components/layout/PageHeader'
import { StockPurchaseForm } from '@/components/stock/StockPurchaseForm'
import { buttonVariants } from '@/components/ui/button'
import { todayDateInput } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getMoneyPeople } from '@/services/money'
import { getProducts } from '@/services/products'
import { getMarketContext } from '@/services/settings'
import { getRestockPrices } from '@/services/stock-purchases'

export const metadata: Metadata = { title: 'Restock' }

export default async function RestockPage({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  const params = await searchParams
  await requirePosAccess('/stock/restock', params)
  const [{ dictionary }, { profile }, people, products] = await Promise.all([
    getDictionary(), getMarketContext(), getMoneyPeople(false), getProducts(),
  ])
  const tracked = products.filter(({ trackStock }) => trackStock)
  const initialProductId = tracked.find(({ id }) => id === params.product)?.id
  const prices = await getRestockPrices(tracked)
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader
        title={dictionary.stock.restock}
        navigation={
          <Link href="/stock/purchases" className={buttonVariants({ variant: 'outline' })}>{dictionary.stock.purchases}</Link>
        }
      />
      {tracked.length
        ? <StockPurchaseForm key={initialProductId} dictionary={dictionary} market={profile} people={people} prices={prices}
            products={tracked} initialProductId={initialProductId} today={todayDateInput(profile)} />
        : <div className="space-y-3 rounded-lg bg-muted/30 p-4"><p>{dictionary.stock.empty}</p>
          <Link href="/products" className={buttonVariants({ variant: 'outline' })}>{dictionary.products}</Link></div>}
    </div>
  )
}
