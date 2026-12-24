import { notFound } from 'next/navigation'

import { MoneyPageClient } from '@/components/money/MoneyPageClient'
import { todayDateInput } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getAvailableMoneyInvoices, getMoneyOverview } from '@/services/money'
import { getProducts } from '@/services/products'

export default async function PersonMoneyPage({ params, searchParams }: {
  params: Promise<{ personId: string }>
  searchParams: Promise<{ direction?: string }>
}) {
  const { personId } = await params
  const query = await searchParams
  await requirePosAccess(`/money/people/${personId}`, query)
  const direction = query.direction === 'weOwe' ? 'weOwe' : 'owedToUs'
  const [{ dictionary, locale }, dashboard, products, invoices] = await Promise.all([
    getDictionary(),
    getMoneyOverview(direction, personId),
    direction === 'weOwe' ? getProducts(true) : [],
    direction === 'owedToUs' ? getAvailableMoneyInvoices() : [],
  ])
  const profile = dashboard.people.find(({ id }) => id === personId)
  if (!profile) notFound()
  return (
    <div className="mx-auto max-w-7xl">
      <MoneyPageClient key={`${personId}-${direction}`} profile={profile} dashboard={dashboard} direction={direction}
        dictionary={dictionary} locale={locale} products={products} invoices={invoices}
        today={todayDateInput(dashboard.market)} />
    </div>
  )
}
