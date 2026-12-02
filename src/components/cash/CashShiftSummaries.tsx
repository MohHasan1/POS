import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import type { CashShiftSummary } from '@/lib/cash-shifts'

export function CashShiftSummaries({ morning, evening, isToday, dictionary, money }: {
  morning: CashShiftSummary
  evening: CashShiftSummary | null
  isToday: boolean
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const copy = dictionary.cashSummary
  const accounts = [
    { key: 'cashMinor', name: copy.hand },
    { key: 'bankMinor', name: dictionary.payrollBank },
  ] as const
  const shifts = [
    { title: copy.shiftMorning, summary: morning, current: isToday && !evening },
    { title: copy.shiftEvening, summary: evening, current: isToday },
  ]

  return (
    <section aria-label={copy.shiftViews} className="grid gap-3 xl:grid-cols-2">
      {shifts.map(({ title, summary, current }) => (
        <Card key={title} className="min-w-0">
          <CardHeader className="pb-2"><CardTitle>{title}</CardTitle></CardHeader>
          <CardContent>
            {summary ? (
              <Table aria-label={title}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{copy.account}</TableHead>
                    <TableHead className="text-right">{copy.opening}</TableHead>
                    <TableHead className="text-right">{copy.income}</TableHead>
                    <TableHead className="text-right">{copy.outflow}</TableHead>
                    <TableHead className="text-right">{current ? copy.current : copy.closing}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {accounts.map(({ key, name }) => (
                    <TableRow key={key}>
                      <TableHead scope="row" className="h-auto py-2">{name}</TableHead>
                      <TableCell className="text-right tabular-nums">{summary.opening ? money(summary.opening[key]) : '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(summary.moneyIn[key])}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(summary.moneyOut[key])}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{summary.closing ? money(summary.closing[key]) : '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-muted-foreground">{copy.eveningNotStarted}</p>
            )}
          </CardContent>
        </Card>
      ))}
    </section>
  )
}
