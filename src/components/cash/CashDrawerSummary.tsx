import type { CSSProperties } from 'react'

import type { CashForTomorrowAllocation } from '@/lib/cash-for-tomorrow'
import { cashDrawerFigures, eveningCashResultFigures } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'
import type { CashReport } from '@/services/cash-report'

import { MetricCards } from './CashSummaryCards'

export function CashDrawerSummary({ report, allocation, nextDayCash, dictionary, money, excludeVat }: {
  report: CashReport
  allocation: CashForTomorrowAllocation | null
  nextDayCash?: number | null
  dictionary: Dictionary
  money: (value: number) => string
  excludeVat: boolean
}) {
  const copy = dictionary.cashSummary
  const figures = cashDrawerFigures(report, copy, allocation, nextDayCash)
  const eveningResults = report.view.shift === 'evening' ? eveningCashResultFigures(report, copy, allocation) : null
  const columns = 'sm:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] lg:grid-cols-[repeat(var(--card-count),minmax(0,1fr))]'
  const accounts = [
    { label: dictionary.payrollCash, values: figures.cash, results: eveningResults },
    { label: dictionary.payrollBank, values: figures.bank },
  ]

  return (
    <section className="space-y-4" aria-label={copy.drawerBalances}>
      {figures.cashOpening && (
        <section aria-label={copy.cashCarryover} className="space-y-2">
          <h2 className="text-sm font-semibold">{copy.cashCarryover}</h2>
          <MetricCards money={money} values={figures.cashOpening} cardClassName="bg-muted/50 [&_p]:text-2xl" columns="sm:grid-cols-2" />
        </section>
      )}
      {accounts.map(({ label, values, results }) => (
        <div key={label} className="space-y-2" style={{ '--card-count': values.length } as CSSProperties}>
          <h2 className="text-sm font-semibold">{label}</h2>
          <MetricCards money={money} values={values} cardClassName="bg-muted/50 [&_p]:text-2xl" columns={columns} />
          {results && <MetricCards money={money} values={results} cardClassName="bg-muted/50 [&_p]:text-2xl" />}
        </div>
      ))}
      {excludeVat && <p className="text-xs text-muted-foreground">{copy.drawerVatHelp}</p>}
    </section>
  )
}
