import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { savedCashClosingReview, type CashClosingReview } from '@/lib/cash-closing-review'
import type { Dictionary } from '@/lib/localization'
import type { CashClosing } from '@/payload-types'

export function CashClosingReviewDetails({ closing, pending, dictionary, date, money }: {
  closing: CashClosing
  pending: CashClosingReview | null
  dictionary: Dictionary
  date: (value: string) => string
  money: (amount: number) => string
}) {
  const saved = savedCashClosingReview(closing)
  const comparison = pending ?? saved
  if (!comparison) return null

  const copy = dictionary.cashSummary
  return (
    <div className="space-y-2">
      {pending ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge variant="destructive">{copy.needsReview}</Badge>
          <p className="text-sm text-muted-foreground">{copy.closingNeedsReviewHelp}</p>
        </div>
      ) : saved && <p className="text-sm text-muted-foreground">{copy.closingReviewedAt.replace('{date}', date(saved.confirmedAt))}</p>}
      <Table className="text-xs" aria-label={copy.reviewClosing}>
        <TableHeader>
          <TableRow>
            <TableHead>{copy.account}</TableHead>
            <TableHead className="text-right whitespace-normal">{copy.reviewExpectedBalance}</TableHead>
            <TableHead className="text-right whitespace-normal">{copy.reviewConfirmedBalance}</TableHead>
            <TableHead className="text-right whitespace-normal">{pending ? copy.reviewBalanceChange : copy.difference}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(['cashMinor', 'bankMinor'] as const).map((account) => {
            const expected = comparison.expected[account]
            const confirmed = comparison.confirmed[account]
            return (
              <TableRow key={account}>
                <TableHead scope="row">{account === 'cashMinor' ? dictionary.payrollCash : dictionary.payrollBank}</TableHead>
                <TableCell className="text-right tabular-nums">{money(expected)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(confirmed)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(pending ? expected - confirmed : confirmed - expected)}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      {saved?.note && <p className="text-sm wrap-anywhere text-muted-foreground">{saved.note}</p>}
    </div>
  )
}
