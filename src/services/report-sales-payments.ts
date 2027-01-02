import type { BusinessReport } from '@/lib/business-report-types'
import { summarizeSalesPayments } from '@/lib/cash'

import { getCashReport } from './cash-report'

export async function getReportSalesPayments({ filter, market, generatedAt }: Pick<BusinessReport,
  'filter' | 'market' | 'generatedAt'>) {
  const { activity: { breakdown }, moneyOut, balances, singleDay } = await getCashReport(filter, market, 1, new Date(generatedAt))
  return { ...summarizeSalesPayments(breakdown), moneyOut, register: singleDay && balances ? {
    opening: balances.carried, closing: balances.closing, moneyIn: balances.moneyIn, moneyOut: balances.moneyOut,
  } : null }
}
