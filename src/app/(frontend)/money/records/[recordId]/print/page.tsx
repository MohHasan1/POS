import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { MoneyStatementDocument } from '@/components/money/MoneyStatementDocument'
import { MoneyStatementPreview } from '@/components/money/MoneyStatementPreview'
import { todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { moneyRecordHref } from '@/lib/money-accounts'
import { buildMoneyStatement, type StatementOptions } from '@/lib/money-statement'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getMoneyRecord } from '@/services/money-record'
import { getShopSettings } from '@/services/settings'

export const metadata: Metadata = { title: 'Money record PDF' }

export default async function MoneyStatementPage({ params, searchParams }: {
  params: Promise<{ recordId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { recordId } = await params
  const query = await searchParams
  const recordHref = moneyRecordHref(recordId)
  await requirePosAccess(recordHref + '/print', query)
  const [record, { dictionary, locale }, settings] = await Promise.all([getMoneyRecord(recordId), getDictionary(), getShopSettings()])
  if (!record) notFound()
  const { market, rows, view: { account } } = record
  const now = new Date()
  const defaults: StatementOptions = {
    from: toMarketDateInput(account.recordDate, market),
    to: todayDateInput(market, now),
    includeNotes: false,
    includeVoided: false,
  }
  const options: StatementOptions = {
    from: Array.isArray(query.from) ? '' : query.from ?? defaults.from,
    to: Array.isArray(query.to) ? '' : query.to ?? defaults.to,
    includeNotes: query.notes === '1',
    includeVoided: query.voided === '1',
  }
  const statement = buildMoneyStatement(rows, account.status, market, options)
  return (
    <MoneyStatementPreview key={JSON.stringify(options)} dictionary={dictionary} recordHref={recordHref}
      initial={options} defaults={defaults} documentTitle={`${account.recordNumber} - ${options.from} - ${options.to}`}>
      {statement && <MoneyStatementDocument account={account} statement={statement} dictionary={dictionary} locale={locale}
        report={{ businessName: settings.sellerNameEnglish || 'QuickPOS', market, generatedAt: now.toISOString() }} />}
    </MoneyStatementPreview>
  )
}
