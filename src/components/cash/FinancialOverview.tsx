import type { Dictionary } from '@/lib/localization'
import type { CashReport } from '@/services/cash-report'

import { MetricCards } from './CashSummaryCards'
import { RegisterBreakdown, MoneyOutBreakdown } from './MoneyOutBreakdown'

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
  const cashLabel = withVat ? copy.netCash : copy.cashHeading
  const metrics = [
    { label: copy.moneyOut, value: moneyOut.totalMinor },
    ...(singleDay ? [{ label: cashLabel, value: balances?.closing.cashMinor ?? null }] : []),
    ...(profit == null ? [] : [{ label: copy.profit, value: profit }]),
  ]

  return (
    <section className="space-y-3 professional-report-section">
      <MetricCards values={metrics} money={money} columns="sm:grid-cols-3 print:grid-cols-3" />
      {singleDay && !balances && <p className="text-sm text-muted-foreground">{copy.cashUnknown}</p>}
      {singleDay && balances && <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
        <span>{withVat ? copy.netBank : copy.bankBalance} <strong>{money(balances.closing.bankMinor)}</strong></span>
      </p>}
      <MoneyOutBreakdown out={moneyOut} dictionary={dictionary} money={money} print={print}>
        {singleDay && balances && <RegisterBreakdown register={{ ...balances, opening: balances.carried }} withVat={withVat}
          dictionary={dictionary} money={money} />}
      </MoneyOutBreakdown>
    </section>
  )
}
