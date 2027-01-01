import type { BusinessReport } from '@/lib/business-report-types'
import { summarizeSalesPayments } from '@/lib/cash'

import { getCashReport } from './cash-report'

export async function getReportSalesPayments({ filter, market, generatedAt }: Pick<BusinessReport,
  'filter' | 'market' | 'generatedAt'>) {
  const { activity: { breakdown }, moneyOut, physical, singleDay } = await getCashReport(filter, market, 1, new Date(generatedAt))
  return { ...summarizeSalesPayments(breakdown), moneyOut, register: singleDay ? physical : null }
}
