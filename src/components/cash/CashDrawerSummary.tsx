import type { CSSProperties } from 'react'

import { cashDrawerFigures } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'
import type { CashReport } from '@/services/cash-report'

import { MetricCards } from './CashSummaryCards'

export function CashDrawerSummary({ report, dictionary, money, excludeVat }: {
  report: CashReport
  dictionary: Dictionary
  money: (value: number) => string
  excludeVat: boolean
}) {
  const copy = dictionary.cashSummary
  const figures = cashDrawerFigures(report, copy)
  const columns = report.view.shift === 'evening'
    ? 'sm:grid-cols-3 xl:grid-cols-[repeat(var(--card-count),minmax(0,1fr))]'
    : 'sm:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] lg:grid-cols-[repeat(var(--card-count),minmax(0,1fr))]'
  const rows = [
    { label: dictionary.payrollCash, values: figures.cash },
    { label: dictionary.payrollBank, values: figures.bank },
  ]

  return (
    <section className="space-y-4" aria-label={copy.drawerBalances}>
      {rows.map(({ label, values }) => (
        <div key={label} className="space-y-2" style={{ '--card-count': values.length } as CSSProperties}>
          <h2 className="text-sm font-semibold">{label}</h2>
          <MetricCards money={money} values={values} cardClassName="bg-muted/50 [&_p]:text-2xl" columns={columns} />
        </div>
      ))}
      {(excludeVat || report.dailyBalanceDate) && (
        <p className="text-xs text-muted-foreground">
          {[report.dailyBalanceDate && copy.balancesForDay.replace('{date}', report.dailyBalanceDate),
            excludeVat && copy.drawerVatHelp].filter(Boolean).join(' ')}
        </p>
      )}
    </section>
  )
}
