import type { CashForTomorrowAllocation } from '@/lib/cash-for-tomorrow'
import { eveningCashTotals } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'
import type { CashReport } from '@/services/cash-report'

export function CashEveningCarryover({ cash, allocation, dictionary, money }: {
  cash: CashReport
  allocation: CashForTomorrowAllocation | null
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const copy = dictionary.cashSummary
  const totals = eveningCashTotals(cash, allocation)
  if (!totals.morningCarry || !totals.withMorning) return null

  const details = [
    { label: copy.eveningWithMorningWithoutStarting, value: totals.withMorningExcludingStarting },
    { label: copy.bankFromMorning, value: totals.morningCarry.bankMinor },
    { label: copy.eveningBankWithMorning, value: totals.withMorning.bankMinor },
  ]

  return (
    <section className="space-y-3">
      <h2 className="font-semibold">{copy.eveningCarryover}</h2>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {details.map(({ label, value }) => (
          <div key={label} className="flex items-baseline gap-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-semibold tabular-nums">{value === null ? '—' : money(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
