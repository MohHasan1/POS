import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { moneyRecordHref } from '@/lib/money-accounts'

import { MoneyPageClient } from '@/components/money/MoneyPageClient'
import { todayDateInput } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getAvailableMoneyInvoices, getMoneyOverview } from '@/services/money'

export const metadata: Metadata = { title: 'Money to Receive' }

export default async function OwedToUsPage({ searchParams }: { searchParams: Promise<{ invoice?: string; record?: string }> }) {
  await requirePosAccess('/money/owed-to-us', await searchParams)
  const params = await searchParams
  const [{ dictionary, locale }, dashboard, invoices] = await Promise.all([
    getDictionary(),
    getMoneyOverview('owedToUs'),
    getAvailableMoneyInvoices(),
  ])
  const linked = dashboard.accounts.find(({ account }) => account.recordNumber === params.record)
  if (linked) redirect(moneyRecordHref(linked.account.id))
  const initialInvoiceId = invoices.some(({ id }) => id === params.invoice) ? params.invoice : undefined
  return (
    <div className="mx-auto max-w-7xl">
      <MoneyPageClient key={initialInvoiceId} dashboard={dashboard} dictionary={dictionary} direction="owedToUs"
        initialInvoiceId={initialInvoiceId} invoices={invoices} locale={locale} products={[]} today={todayDateInput(dashboard.market)} />
    </div>
  )
}
