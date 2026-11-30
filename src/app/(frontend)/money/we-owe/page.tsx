import type { Metadata } from 'next'

import { MoneyPageClient } from '@/components/money/MoneyPageClient'
import { todayDateInput } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getMoneyDashboard } from '@/services/money'
import { getProducts } from '@/services/products'

export const metadata: Metadata = { title: 'Money to Pay' }

export default async function WeOwePage({ searchParams }: { searchParams: Promise<{ record?: string }> }) {
  const params = await searchParams
  await requirePosAccess('/money/we-owe', params)
  const [{ dictionary, locale }, dashboard, products] = await Promise.all([
    getDictionary(),
    getMoneyDashboard('weOwe'),
    getProducts(true),
  ])
  const record = typeof params.record === 'string' ? params.record : undefined
  return <div className="mx-auto max-w-7xl"><MoneyPageClient key={record} dashboard={dashboard} dictionary={dictionary} direction="weOwe" initialSearch={record} invoices={[]} locale={locale} products={products} today={todayDateInput(dashboard.market)} /></div>
}
