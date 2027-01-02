import type { Metadata } from 'next'

import { PageHeader } from '@/components/layout/PageHeader'
import { CashSummaryClient } from '@/components/cash/CashSummaryClient'
import { ReportNavigation } from '@/components/reports/ReportNavigation'
import { todayDateInput } from '@/lib/calendar'
import { cashReportFilter, cashSummaryPath } from '@/lib/cash-summary-view'
import { cashShiftFilter } from '@/lib/cash-shifts'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getCashClosingForReport } from '@/services/cash-closing'
import { getCashSummary } from '@/services/cash-summary'
import { getCashSaleReview } from '@/services/cash-sale-review'
import { getFundingReview } from '@/services/funding-review'

export const metadata: Metadata = { title: 'Cash Summary' }

export default async function CashSummaryPage({ searchParams }: {
  searchParams: Promise<{ period?: string; start?: string; end?: string; page?: string; shift?: string }>
}) {
  const params = await searchParams
  await requirePosAccess(cashSummaryPath, params)
  const filter = cashReportFilter(params)
  const page = Number(params.page)
  const { dictionary, locale } = await getDictionary()
  const now = new Date()
  const { cash, business } = await getCashSummary(filter, locale, Number.isSafeInteger(page) ? page : 1, cashShiftFilter(params.shift), now)
  const { market } = business
  const today = todayDateInput(market, now)
  const isTotal = cash.view.shift === 'total'
  const [review, fundingReview, closing] = await Promise.all([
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
        profitBySource={business.profitBySource} summary={business.summary} warnings={business.warnings}
        cash={cash} review={review} fundingReview={fundingReview} />
    </div>
  )
}
