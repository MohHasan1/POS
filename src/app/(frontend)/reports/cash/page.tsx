import type { Metadata } from 'next'

import { PageHeader } from '@/components/layout/PageHeader'
import { CashSummaryClient } from '@/components/cash/CashSummaryClient'
import { ReportNavigation } from '@/components/reports/ReportNavigation'
import { todayDateInput } from '@/lib/calendar'
import { cashReportFilter, cashSummaryPath } from '@/lib/cash-summary-view'
import { cashShiftFilter } from '@/lib/cash-shifts'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getBusinessReport } from '@/services/business-reporting'
import { getCashClosingForReport } from '@/services/cash-closing'
import { getCashReport } from '@/services/cash-report'
import { getCashSaleReview } from '@/services/cash-sale-review'
import { getFundingReview } from '@/services/funding-review'
import { getMarketContext } from '@/services/settings'

export const metadata: Metadata = { title: 'Cash Summary' }

export default async function CashSummaryPage({ searchParams }: {
  searchParams: Promise<{ period?: string; start?: string; end?: string; page?: string; shift?: string }>
}) {
  const params = await searchParams
  await requirePosAccess(cashSummaryPath, params)
  const filter = cashReportFilter(params)
  const page = Number(params.page)
  const [{ dictionary, locale }, { profile: market }] = await Promise.all([getDictionary(), getMarketContext()])
  const now = new Date()
  const today = todayDateInput(market, now)
  const cash = await getCashReport(filter, market, Number.isSafeInteger(page) ? page : 1, now, undefined, cashShiftFilter(params.shift))
  const isTotal = cash.view.shift === 'total'
  const [business, review, fundingReview, closing] = await Promise.all([
    isTotal ? getBusinessReport(filter, locale, false, now) : null,
    isTotal ? getCashSaleReview(market) : null,
    isTotal ? getFundingReview(filter, market, now) : [],
    cash.singleDay ? getCashClosingForReport(filter, market, now, cash.dayClosing, cash.physicalDayClosing) : null,
  ])
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHeader title={dictionary.cashSummaryTitle} description={dictionary.cashSummaryDescription} />
      <ReportNavigation active="cash" dictionary={dictionary} />
      <CashSummaryClient key={JSON.stringify(filter)} dictionary={dictionary} locale={locale}
        today={today} filter={filter} market={market} closing={closing}
        profitBySource={business?.profitBySource} summary={business?.summary} warnings={business?.warnings} cash={cash} review={review} fundingReview={fundingReview} />
    </div>
  )
}
