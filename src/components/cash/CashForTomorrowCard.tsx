import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { CashForTomorrowAllocation } from '@/lib/cash-for-tomorrow'
import type { Dictionary } from '@/lib/localization'

export function CashForTomorrowBreakdown({ allocation, dictionary, money }: {
  allocation: CashForTomorrowAllocation
  dictionary: Dictionary
  money: (amount: number) => string
}) {
  const copy = dictionary.cashSummary
  const { change, evening, morning } = allocation
  if (!change) return null
  const rows = evening
    ? [{ label: copy.shiftEvening, ...evening }, { label: copy.shiftMorning, ...morning }]
    : [{ label: copy.shiftMorning, ...morning }]

  return (
    <div className="space-y-1">
      <p className="text-sm text-muted-foreground">
        {change > 0 ? copy.extraCashForTomorrow : copy.releasedStartingCash} <strong className="tabular-nums">{money(Math.abs(change))}</strong>
      </p>
      <Table aria-label={copy.cashForTomorrow}>
        <TableHeader>
          <TableRow>
            <TableHead>{copy.cashShift}</TableHead>
            <TableHead className="text-right">{change > 0 ? copy.cashSetAside : copy.cashReleased}</TableHead>
            <TableHead className="whitespace-normal text-right">{copy.shiftCashAfterStartingAdjustment}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ label, adjustment, cashLeft }) => (
            <TableRow key={label}>
              <TableHead scope="row">{label}</TableHead>
              <TableCell className="text-right tabular-nums">{money(Math.abs(adjustment))}</TableCell>
              <TableCell className="text-right tabular-nums">{money(cashLeft)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export function CashForTomorrowCard({ amount, allocation, needsReview, dictionary, money }: {
  amount: number | null | undefined
  allocation: CashForTomorrowAllocation | null
  needsReview: boolean
  dictionary: Dictionary
  money: (amount: number) => string
}) {
  const copy = dictionary.cashSummary
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{copy.cashForTomorrow}</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        {amount == null
          ? <p className="text-sm text-muted-foreground">{copy.cashForTomorrowPending}</p>
          : <p className="font-semibold tabular-nums">{money(amount)}</p>}
        {needsReview && <p className="text-sm text-muted-foreground">{copy.reviewCarryHelp}</p>}
        {allocation && <CashForTomorrowBreakdown allocation={allocation} dictionary={dictionary} money={money} />}
      </CardContent>
    </Card>
  )
}
