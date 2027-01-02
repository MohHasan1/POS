import type { Dictionary } from '@/lib/localization'
import type { CashReport } from '@/services/cash-report'

import { MetricCards } from './CashSummaryCards'
import { MoneyOutBreakdown } from './MoneyOutBreakdown'

export function FinancialOverview({ cash, dictionary, money, profit, withVat, print }: {
  cash: CashReport
  dictionary: Dictionary
  money: (amount: number) => string
  profit?: number
  withVat: boolean
  print?: boolean
}) {
  const { moneyOut, balances, singleDay } = cash
  const copy = dictionary.funding
  const metrics = [
    { label: copy.moneyOut, value: moneyOut.totalMinor },
    ...(singleDay ? [
      { label: withVat ? copy.netCash : copy.cashHeading, value: balances?.closing.cashMinor ?? null },
      { label: withVat ? copy.netBank : copy.bankBalance, value: balances?.closing.bankMinor ?? null },
    ] : []),
    ...(profit == null ? [] : [{ label: copy.profit, value: profit }]),
  ]

  return (
    <section className="space-y-3 professional-report-section">
      <MetricCards values={metrics} money={money}
        columns={singleDay ? 'sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4' : 'sm:grid-cols-2 print:grid-cols-2'} />
      {singleDay && !balances && <p className="text-sm text-muted-foreground">{copy.cashUnknown}</p>}
      {moneyOut.totalMinor > 0 && <MoneyOutBreakdown out={moneyOut} dictionary={dictionary} money={money} print={print} />}
    </section>
  )
}
