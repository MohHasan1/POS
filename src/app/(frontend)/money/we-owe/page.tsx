import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { moneyRecordHref } from '@/lib/money-accounts'

import { OutstandingRefunds } from '@/components/money/OutstandingRefunds'
import { marketLocale } from '@/lib/market'
import { getOutstandingRefunds } from '@/services/invoice-credits'
import { MoneyPageClient } from '@/components/money/MoneyPageClient'
import { todayDateInput } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getMoneyOverview } from '@/services/money'
import { getProducts } from '@/services/products'

export const metadata: Metadata = { title: 'Money to Pay' }

export default async function WeOwePage({ searchParams }: { searchParams: Promise<{ record?: string }> }) {
  const params = await searchParams
  await requirePosAccess('/money/we-owe', params)
  const [{ dictionary, locale }, dashboard, products, refunds] = await Promise.all([
    getDictionary(),
    getMoneyOverview('weOwe'),
    getProducts(true),
    getOutstandingRefunds(),
  ])
  const linked = dashboard.accounts.find(({ account }) => account.recordNumber === params.record)
  if (linked) redirect(moneyRecordHref(linked.account.id))
  return <div className="mx-auto max-w-7xl">
    <MoneyPageClient dashboard={dashboard} dictionary={dictionary} direction="weOwe"
      invoices={[]} locale={locale} products={products} today={todayDateInput(dashboard.market)}
      beforeFilters={<OutstandingRefunds refunds={refunds} dictionary={dictionary} locale={marketLocale(dashboard.market, locale)} />} />
  </div>
}
