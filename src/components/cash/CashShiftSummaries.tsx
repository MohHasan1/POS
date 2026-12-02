import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { CashShiftSummary } from '@/lib/cash-shifts'
import { cashBeforeOwnerPickup, cashBusinessMoneyOut, cashShiftChange } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'

function CashShiftBalanceTable({ title, summary, current, openingLabel, dictionary, money }: {
  title: string
  summary: CashShiftSummary
  current: boolean
  openingLabel: string
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const copy = dictionary.cashSummary
  const { opening, closing, moneyIn, ownerPickup } = summary
  const accounts = [
    { key: 'cashMinor', name: copy.hand },
    { key: 'bankMinor', name: dictionary.payrollBank },
  ] as const
  const hasPickup = ownerPickup.cashMinor !== 0 || ownerPickup.bankMinor !== 0
  const ending = closing && cashBeforeOwnerPickup(closing, ownerPickup)
  const businessMoneyOut = cashBusinessMoneyOut(summary)
  const change = cashShiftChange(summary)
  const closingLabel = current ? copy.current : copy.closing

  return (
    <>
      <Table aria-label={title}>
        <TableHeader>
          <TableRow>
            <TableHead>{copy.account}</TableHead>
            <TableHead className="text-right">{openingLabel}</TableHead>
            <TableHead className="text-right">{copy.income}</TableHead>
            <TableHead className="text-right">{copy.outflow}</TableHead>
            <TableHead className="whitespace-normal text-right">{hasPickup ? copy.balanceBeforePickup : closingLabel}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {accounts.map(({ key, name }) => (
            <TableRow key={key}>
              <TableHead scope="row" className="h-auto py-2">{name}</TableHead>
              <TableCell className="text-right tabular-nums">{opening ? money(opening[key]) : '—'}</TableCell>
              <TableCell className="text-right tabular-nums">{money(moneyIn[key])}</TableCell>
              <TableCell className="text-right tabular-nums">{money(businessMoneyOut[key])}</TableCell>
              <TableCell className="text-right tabular-nums">
                <span className="font-semibold">{ending ? money(ending[key]) : '—'}</span>
                <span className="block whitespace-normal text-xs text-muted-foreground">
                  {copy.shiftChange} {money(change[key])}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {hasPickup && (
        <dl className="mt-3 space-y-1 border-t pt-2 text-xs">
          {accounts.filter(({ key }) => ownerPickup[key] !== 0).map(({ key, name }) => (
            <div key={key} className="flex flex-wrap justify-between gap-x-2 gap-y-1">
              <dt className="text-muted-foreground">{copy.ownerPickup} · {name}</dt>
              <dd className="tabular-nums">
                {money(-ownerPickup[key])}
                {closing && <span className="text-muted-foreground"> · {copy.balanceAfterPickup} {money(closing[key])}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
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
    { title: copy.shiftMorning, summary: morning, current: isToday && !evening, openingLabel: copy.opening },
    { title: copy.shiftEvening, summary: evening, current: isToday, openingLabel: copy.eveningOpening },
  ]

  return (
    <section aria-label={copy.shiftViews} className="grid gap-3 xl:grid-cols-2">
      {shifts.map(({ title, summary, current, openingLabel }) => (
        <Card key={title} className="min-w-0">
          <CardHeader className="pb-2"><CardTitle>{title}</CardTitle></CardHeader>
          <CardContent>
            {summary ? (
              <CashShiftBalanceTable title={title} summary={summary} current={current} openingLabel={openingLabel}
                dictionary={dictionary} money={money} />
            ) : (
              <p className="text-sm text-muted-foreground">{copy.eveningNotStarted}</p>
            )}
          </CardContent>
        </Card>
      ))}
    </section>
  )
}
