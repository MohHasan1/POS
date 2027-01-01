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
  const { physical, moneyOut, balances, singleDay } = cash
  const copy = dictionary.funding
  const physicalLabel = withVat ? copy.physical : copy.cashHeading
  const metrics = [
    { label: copy.moneyOut, value: moneyOut.totalMinor },
    ...(singleDay ? [{ label: physicalLabel, value: physical?.closing.cashMinor ?? null }] : []),
    ...(profit == null ? [] : [{ label: copy.profit, value: profit }]),
  ]

  return (
    <section className="space-y-3 professional-report-section">
      <MetricCards values={metrics} money={money} columns="sm:grid-cols-3 print:grid-cols-3" />
      {singleDay && !physical && <p className="text-sm text-muted-foreground">{copy.cashUnknown}</p>}
      {singleDay && withVat && balances && <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
        <span>{copy.netCash} <strong>{money(balances.closing.cashMinor)}</strong></span>
        <span>{copy.netBank} <strong>{money(balances.closing.bankMinor)}</strong></span>
      </p>}
      <MoneyOutBreakdown out={moneyOut} dictionary={dictionary} money={money} print={print}>
        {singleDay && physical && <RegisterBreakdown register={physical} withVat={withVat}
          dictionary={dictionary} money={money} />}
      </MoneyOutBreakdown>
    </section>
  )
}
