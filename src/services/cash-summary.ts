import type { BusinessReportFilter } from '@/lib/business-report-types'
import type { CashShift } from '@/lib/cash-shifts'
import type { Locale } from '@/lib/localization'

import { getBusinessReport } from './business-reporting'
import { getCashReport } from './cash-report'
import { getMarketContext } from './settings'

export async function getCashSummary(
  filter: BusinessReportFilter, locale: Locale, page: number | 'all', shift: CashShift, now = new Date(),
) {
  const { profile } = await getMarketContext()
  const cash = await getCashReport(filter, profile, page, now, undefined, shift)
  const business = await getBusinessReport(filter, locale, false, now, cash.profitWindow)
  return { cash, business }
}
