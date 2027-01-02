'use client'

import Link from 'next/link'
import { useState } from 'react'

import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { BusinessReportFilter } from '@/lib/business-report-types'
import { cashSummaryHref } from '@/lib/cash-summary-view'
import type { Dictionary } from '@/lib/localization'
import { CashMovementDetails, cashMovementTitle } from './CashMovementDetails'
import type { CashReport } from '@/services/cash-report'

import { CashInvoiceLink } from './CashInvoiceLink'
import { CashMovementShiftDialog } from './CashMovementShiftDialog'

export function CashMovementHistory({ cash, filter, dictionary, moneyLocale, date, money, onSaved }: {
  cash: CashReport
  filter: BusinessReportFilter
  dictionary: Dictionary
  moneyLocale: string
  date: (value: string) => string
  money: (amount: number) => string
  onSaved: () => void
}) {
  const { activity, view } = cash
  const copy = dictionary.cashSummary
  const shiftNames = { morning: copy.shiftMorning, evening: copy.shiftEvening }
  const showActions = activity.history.some(({ canChangeShift }) => canChangeShift)
  const [movement, setMovement] = useState<CashReport['activity']['history'][number] | null>(null)

  return (
    <section id="cash-history" className="space-y-3">
      <h2 className="font-semibold">{copy.history}</h2>
      {activity.history.length ? (
        <Card>
          <Table aria-label={dictionary.cashSummary.history}>
            <TableHeader>
              <TableRow>
                <TableHead>{dictionary.date}</TableHead>
                <TableHead>{copy.kind}</TableHead>
                {view.handoverAt && <TableHead>{copy.cashShift}</TableHead>}
                <TableHead className="text-right">{copy.hand}</TableHead>
                <TableHead className="text-right">{dictionary.payrollBank}</TableHead>
                <TableHead className="text-right">{dictionary.funding.outside}</TableHead>
                {showActions && <TableHead className="text-right">{dictionary.actions}</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {activity.history.map((row) => {
                const invoiceNumber = row.source?.startsWith('sale:') ? row.note : null
                return (
                  <TableRow key={row.id}>
                    <TableCell>{date(row.effectiveAt)}</TableCell>
                    <TableCell>
                      <div>{cashMovementTitle(row, dictionary)}</div>
                      <CashMovementDetails row={row} dictionary={dictionary} money={money} />
                      {(row.note || row.invoiceId) && (
                        <p className="flex max-w-sm flex-wrap gap-x-2 text-xs text-muted-foreground wrap-anywhere whitespace-normal">
                          {row.creditNoteId
                            ? <Link href={`/credit-notes/${row.creditNoteId}`} target="_blank" rel="noopener noreferrer"
                              className="font-medium text-primary underline underline-offset-4">{row.note || dictionary.invoiceCredit.title}</Link>
                            : row.note && !invoiceNumber && <span>{row.note}</span>}
                          {row.invoiceId ? (
                            <CashInvoiceLink invoiceId={row.invoiceId}>{invoiceNumber || dictionary.viewPrintInvoice}</CashInvoiceLink>
                          ) : invoiceNumber}
                        </p>
                      )}
                    </TableCell>
                    {view.handoverAt && <TableCell>{row.shift ? shiftNames[row.shift] : '—'}</TableCell>}
                    <TableCell className="text-right tabular-nums">{row.cashMinor ? money(row.cashMinor) : '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.bankMinor ? money(row.bankMinor) : '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.outsideMinor ? money(row.outsideMinor) : '—'}</TableCell>
                    {showActions && (
                      <TableCell className="text-right">
                        {row.canChangeShift && (
                          <Button variant="outline" size="sm" onClick={() => setMovement(row)}>{copy.changeShift}</Button>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Card>
      ) : <p className="text-sm text-muted-foreground">{copy.noHistory}</p>}
      {activity.totalPages > 1 && (
        <nav className="flex flex-wrap items-center justify-between gap-2" aria-label={copy.history}>
          <p className="text-sm text-muted-foreground">{dictionary.pageOf
            .replace('{page}', new Intl.NumberFormat(moneyLocale).format(activity.page))
            .replace('{total}', new Intl.NumberFormat(moneyLocale).format(activity.totalPages))}</p>
          <div className="flex gap-2">
            {activity.page > 1 && (
              <Link className={buttonVariants({ variant: 'outline', size: 'sm' })} href={cashSummaryHref(filter, { page: activity.page - 1, shift: view.shift }) + '#cash-history'}>{dictionary.previous}</Link>
            )}
            {activity.page < activity.totalPages && (
              <Link className={buttonVariants({ variant: 'outline', size: 'sm' })} href={cashSummaryHref(filter, { page: activity.page + 1, shift: view.shift }) + '#cash-history'}>{dictionary.next}</Link>
            )}
          </div>
        </nav>
      )}
      {movement?.shift && (
        <CashMovementShiftDialog movementId={movement.id} shift={movement.shift} note={movement.note} dictionary={dictionary}
          onClose={() => setMovement(null)} onSaved={() => { setMovement(null); onSaved() }} />
      )}
    </section>
  )
}
