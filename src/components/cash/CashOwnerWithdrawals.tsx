import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ownerWithdrawalSections } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'
import type { CashReport } from '@/services/cash-report'

export function CashOwnerWithdrawals({ cash, dictionary, money }: {
  cash: CashReport
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const copy = dictionary.cashSummary
  const sections = ownerWithdrawalSections(cash, copy)
  if (!sections.length) return null

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {sections.map(({ title, includesMorning, values }) => (
        <Card key={title} className={sections.length === 1 ? 'sm:col-span-2' : undefined}>
          <CardHeader>
            <CardTitle>{title}</CardTitle>
            {includesMorning && <p className="text-xs text-muted-foreground">{copy.includesMorningWithdrawals}</p>}
          </CardHeader>
          <CardContent>
            <dl className="flex flex-wrap gap-x-6 gap-y-3">
              {values.map(({ label, value }) => (
                <div key={label}>
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="font-semibold tabular-nums">{value === null ? '—' : money(value)}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
