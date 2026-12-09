import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { CashShiftSummary } from '@/lib/cash-shifts'
import type { CashForTomorrowAllocation } from '@/lib/cash-for-tomorrow'
import { cashAfterSetAside, cashBusinessBalances, cashBusinessMoneyOut, cashSetAsideFigure, cashSetAsideForShift, cashShiftChange } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'

function CashShiftBalanceTable({ title, summary, current, openingLabel, shift, allocation, dictionary, money }: {
  title: string
  summary: CashShiftSummary
  current: boolean
  openingLabel: string
  shift: 'morning' | 'evening'
  allocation?: CashForTomorrowAllocation | null
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const copy = dictionary.cashSummary
  const { moneyIn, moneyAdded } = summary
  const showEveningOnly = shift === 'evening'
  const balances = cashBusinessBalances(summary)
  const setAside = cashSetAsideForShift(allocation, shift)
  const opening = balances.opening && cashAfterSetAside(balances.opening, showEveningOnly ? cashSetAsideForShift(allocation, 'morning') : 0)
  const closing = balances.closing && cashAfterSetAside(balances.closing, cashSetAsideForShift(allocation, showEveningOnly ? 'total' : 'morning'))
  const accounts = [
    { key: 'cashMinor', name: copy.hand },
    { key: 'bankMinor', name: dictionary.payrollBank },
  ] as const
  const businessMoneyOut = cashBusinessMoneyOut(summary)
  const change = cashAfterSetAside(cashShiftChange(summary), setAside)
  const closingLabel = current ? copy.current : copy.closing

  return (
    <Table aria-label={title}>
      <TableHeader>
        <TableRow>
          <TableHead>{copy.account}</TableHead>
          <TableHead className="whitespace-normal text-right">{openingLabel}</TableHead>
          <TableHead className="text-right">{copy.income}</TableHead>
          <TableHead className="whitespace-normal text-right">{copy.moneyAdded}</TableHead>
          <TableHead className="text-right">{copy.outflow}</TableHead>
          {setAside !== 0 && <TableHead className="whitespace-normal text-right">{cashSetAsideFigure(setAside, copy).label}</TableHead>}
          <TableHead className="whitespace-normal text-right">{showEveningOnly ? copy.morningAndEvening : closingLabel}</TableHead>
          {showEveningOnly && <TableHead className="whitespace-normal text-right">{copy.eveningOnly}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {accounts.map(({ key, name }) => (
          <TableRow key={key}>
            <TableHead scope="row" className="h-auto py-2">{name}</TableHead>
            <TableCell className="text-right tabular-nums">{opening ? money(opening[key]) : '—'}</TableCell>
            <TableCell className="text-right tabular-nums">{money(moneyIn[key])}</TableCell>
            <TableCell className="text-right tabular-nums">{money(moneyAdded[key])}</TableCell>
            <TableCell className="text-right tabular-nums">{money(businessMoneyOut[key])}</TableCell>
            {setAside !== 0 && <TableCell className="text-right tabular-nums">{key === 'cashMinor' ? money(Math.abs(setAside)) : '—'}</TableCell>}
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

export function CashShiftSummaries({ morning, evening, allocation, isToday, dictionary, money }: {
  morning: CashShiftSummary
  evening: CashShiftSummary | null
  allocation?: CashForTomorrowAllocation | null
  isToday: boolean
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const copy = dictionary.cashSummary
  const shifts = [
    { shift: 'morning', title: copy.shiftMorning, summary: morning, current: isToday && !evening, openingLabel: copy.opening },
    { shift: 'evening', title: copy.shiftEvening, summary: evening, current: isToday, openingLabel: copy.eveningOpening },
  ] as const

  return (
    <section aria-label={copy.shiftViews} className="grid gap-3 xl:grid-cols-2 print:grid-cols-1">
      {shifts.map(({ shift, title, summary, current, openingLabel }) => (
        <Card key={title} className="min-w-0 report-avoid-break print:rounded-none print:shadow-none">
          <CardHeader className="pb-2"><CardTitle>{title}</CardTitle></CardHeader>
          <CardContent>
            {summary ? (
              <CashShiftBalanceTable title={title} summary={summary} current={current} openingLabel={openingLabel}
                shift={shift} allocation={allocation} dictionary={dictionary} money={money} />
            ) : (
              <p className="text-sm text-muted-foreground">{copy.eveningNotStarted}</p>
            )}
          </CardContent>
        </Card>
      ))}
    </section>
  )
}
