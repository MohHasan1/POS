import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { CashShiftSummary } from '@/lib/cash-shifts'
import { cashBusinessBalances, cashBusinessMoneyOut, cashShiftChange } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'

function CashShiftBalanceTable({ title, summary, current, openingLabel, showEveningOnly, dictionary, money }: {
  title: string
  summary: CashShiftSummary
  current: boolean
  openingLabel: string
  showEveningOnly: boolean
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const copy = dictionary.cashSummary
  const { moneyIn, openingOwnerPickup } = summary
  const { opening, closing, pickup } = cashBusinessBalances(summary)
  const accounts = [
    { key: 'cashMinor', name: copy.hand },
    { key: 'bankMinor', name: dictionary.payrollBank },
  ] as const
  const hasPickup = pickup.cashMinor !== 0 || pickup.bankMinor !== 0
  const hasOpeningPickup = openingOwnerPickup.cashMinor !== 0 || openingOwnerPickup.bankMinor !== 0
  const businessMoneyOut = cashBusinessMoneyOut(summary)
  const change = cashShiftChange(summary)
  const closingLabel = current ? copy.current : copy.closing

  return (
    <Table aria-label={title}>
      <TableHeader>
        <TableRow>
          <TableHead>{copy.account}</TableHead>
          <TableHead className="whitespace-normal text-right">{hasOpeningPickup ? copy.openingBeforePickup : openingLabel}</TableHead>
          <TableHead className="text-right">{copy.income}</TableHead>
          <TableHead className="text-right">{copy.outflow}</TableHead>
          <TableHead className="whitespace-normal text-right">{showEveningOnly ? copy.morningAndEvening : hasPickup ? copy.balanceBeforePickup : closingLabel}</TableHead>
          {showEveningOnly && <TableHead className="whitespace-normal text-right">{copy.eveningOnly}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map(({ key, name }) => (
          <TableRow key={key}>
            <TableHead scope="row" className="h-auto py-2">{name}</TableHead>
            <TableCell className="text-right tabular-nums">
              {opening ? money(opening[key]) : '—'}
              {openingOwnerPickup[key] !== 0 && summary.opening && (
                <span className="block whitespace-normal text-xs text-muted-foreground">
                  {copy.actualEveningOpening} {money(summary.opening[key])}
                </span>
              )}
            </TableCell>
            <TableCell className="text-right tabular-nums">{money(moneyIn[key])}</TableCell>
            <TableCell className="text-right tabular-nums">{money(businessMoneyOut[key])}</TableCell>
            <TableCell className="text-right tabular-nums">
              <span className="font-semibold">{closing ? money(closing[key]) : '—'}</span>
              {!showEveningOnly && <span className="block whitespace-normal text-xs text-muted-foreground">
                {copy.shiftChange} {money(change[key])}
              </span>}
            </TableCell>
            {showEveningOnly && <TableCell className="text-right font-semibold tabular-nums">{money(change[key])}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export function CashShiftSummaries({ morning, evening, isToday, dictionary, money }: {
  morning: CashShiftSummary
  evening: CashShiftSummary | null
  isToday: boolean
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const copy = dictionary.cashSummary
  const shifts = [
    { title: copy.shiftMorning, summary: morning, current: isToday && !evening, openingLabel: copy.opening, showEveningOnly: false },
    { title: copy.shiftEvening, summary: evening, current: isToday, openingLabel: copy.eveningOpening, showEveningOnly: true },
  ]

  return (
    <section aria-label={copy.shiftViews} className="grid gap-3 xl:grid-cols-2">
      {shifts.map(({ title, summary, current, openingLabel, showEveningOnly }) => (
        <Card key={title} className="min-w-0">
          <CardHeader className="pb-2"><CardTitle>{title}</CardTitle></CardHeader>
          <CardContent>
            {summary ? (
              <CashShiftBalanceTable title={title} summary={summary} current={current} openingLabel={openingLabel}
                showEveningOnly={showEveningOnly} dictionary={dictionary} money={money} />
            ) : (
              <p className="text-sm text-muted-foreground">{copy.eveningNotStarted}</p>
            )}
          </CardContent>
        </Card>
      ))}
    </section>
  )
}
