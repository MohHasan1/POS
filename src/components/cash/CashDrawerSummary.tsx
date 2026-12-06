import type { CSSProperties } from 'react'

import type { CashForTomorrowAllocation } from '@/lib/cash-for-tomorrow'
import { cashDrawerFigures, eveningCashResultFigures } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'
import type { CashReport } from '@/services/cash-report'

import { MetricCards } from './CashSummaryCards'

export function CashDrawerSummary({ report, allocation, dictionary, money, excludeVat }: {
  report: CashReport
  allocation: CashForTomorrowAllocation | null
  dictionary: Dictionary
  money: (value: number) => string
  excludeVat: boolean
}) {
  const copy = dictionary.cashSummary
  const figures = cashDrawerFigures(report, copy, allocation)
  const eveningResults = report.view.shift === 'evening' ? eveningCashResultFigures(report, copy, allocation) : null
  const columns = 'sm:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] lg:grid-cols-[repeat(var(--card-count),minmax(0,1fr))]'
  const rows = [
    { label: dictionary.payrollCash, values: figures.cash, results: eveningResults },
    { label: dictionary.payrollBank, values: figures.bank },
  ]

  return (
    <section className="space-y-4" aria-label={copy.drawerBalances}>
      {rows.map(({ label, values, results }) => (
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
