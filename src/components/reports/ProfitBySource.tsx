import { MetricCards } from '@/components/cash/CashSummaryCards'
import type { BusinessReport } from '@/lib/business-report-types'
import type { Dictionary } from '@/lib/localization'

export function ProfitBySource({ report, dictionary, money, beforeSalary }: {
  report: Pick<BusinessReport, 'profitBySource' | 'filter' | 'summary'>
  dictionary: Dictionary
  money: (amount: number) => string
  beforeSalary?: boolean
}) {
  const copy = dictionary.funding
  const { cashMinor, bankMinor, otherMinor } = report.profitBySource
  const daily = beforeSalary || report.filter.period === 'today' || report.filter.period === 'yesterday'
  const total = daily ? report.summary.salesContributionMinor - report.summary.expenseMinor : report.summary.operatingProfitMinor
  const values = [
    { label: copy.cashProfit, value: cashMinor },
    { label: copy.bankProfit, value: bankMinor },
    ...(otherMinor ? [{ label: copy.otherProfit, value: otherMinor }] : []),
  ]
  return (
    <section className="space-y-2 professional-report-section report-avoid-break">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">{daily ? copy.dailyProfit : dictionary.operatingProfit}</h2>
        <strong className="tabular-nums">{money(total)}</strong>
      </div>
      <MetricCards values={values} money={money}
        columns={otherMinor ? 'sm:grid-cols-3 print:grid-cols-3' : 'sm:grid-cols-2 print:grid-cols-2'} />
      <p className="text-xs text-muted-foreground">{copy.sourceProfitHelp}</p>
      {report.summary.recordExpenseMinor > 0 && <p className="text-xs text-muted-foreground">
        {copy.recordExpense} <span className="tabular-nums">{money(report.summary.recordExpenseMinor)}</span>
      </p>}
    </section>
  )
}
