import { combinedAmount, eveningCashTotals } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'
import type { CashReport } from '@/services/cash-report'

import { MetricCards } from './CashSummaryCards'

export function CashEveningCarryover({ cash, dictionary, money }: {
  cash: CashReport
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const copy = dictionary.cashSummary
  const totals = eveningCashTotals(cash)

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-semibold">{copy.eveningCarryover}</h2>
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="text-muted-foreground">{copy.eveningMoneyOut}</span>
          <strong className="tabular-nums">{money(combinedAmount(totals.moneyOut) ?? 0)}</strong>
        </p>
      </div>
      <MetricCards money={money} columns="sm:grid-cols-2 xl:grid-cols-4" values={[
        { label: copy.eveningWithMorningAndStarting, value: totals.withMorning?.cashMinor ?? null },
        { label: copy.eveningWithMorningWithoutStarting, value: totals.withMorningExcludingStarting },
        { label: copy.eveningCashWithStarting, value: totals.withStartingCash },
        { label: copy.eveningCashOnly, value: totals.evening.cashMinor },
      ]} />
      {totals.morningCarry && totals.withMorning && (
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <div className="flex items-baseline gap-2">
            <dt className="text-muted-foreground">{copy.bankFromMorning}</dt>
            <dd className="font-semibold tabular-nums">{money(totals.morningCarry.bankMinor)}</dd>
          </div>
          <div className="flex items-baseline gap-2">
            <dt className="text-muted-foreground">{copy.eveningBankWithMorning}</dt>
            <dd className="font-semibold tabular-nums">{money(totals.withMorning.bankMinor)}</dd>
          </div>
        </dl>
      )}
    </section>
  )
}
