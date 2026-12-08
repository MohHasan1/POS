import type { CashForTomorrowAllocation } from '@/lib/cash-for-tomorrow'
import { eveningCashCarryoverFigures } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'
import type { CashReport } from '@/services/cash-report'

export function CashEveningCarryover({ cash, allocation, dictionary, money }: {
  cash: CashReport
  allocation: CashForTomorrowAllocation | null
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const details = eveningCashCarryoverFigures(cash, dictionary.cashSummary, allocation)
  if (!details.length) return null

  return (
    <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
      {details.map(({ label, value }) => (
        <div key={label} className="flex items-baseline gap-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold tabular-nums">{money(value)}</dd>
        </div>
      ))}
    </dl>
  )
}
