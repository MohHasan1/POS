import { notFound } from 'next/navigation'

import { MoneyRecordClient } from '@/components/money/MoneyRecordClient'
import { todayDateInput } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getMoneyPeople } from '@/services/money'
import { getMoneyRecord } from '@/services/money-record'
import { getProducts } from '@/services/products'

export default async function MoneyRecordPage({ params }: { params: Promise<{ recordId: string }> }) {
  const { recordId } = await params
  await requirePosAccess(`/money/records/${recordId}`)
  const [record, { dictionary, locale }] = await Promise.all([getMoneyRecord(recordId), getDictionary()])
  if (!record) notFound()
  const { view, market, rows } = record
  const editable = view.account.status === 'confirmed' && !view.account.stockPurchase && !view.credit
  const [people, products] = await Promise.all([
    editable ? getMoneyPeople() : [],
    editable && view.account.direction === 'weOwe' ? getProducts(true) : [],
  ])
  return (
    <div className="mx-auto max-w-6xl">
      <MoneyRecordClient key={recordId} view={view} rows={rows} market={market} today={todayDateInput(market)}
        dictionary={dictionary} locale={locale} people={people} products={products} />
    </div>
  )
}
