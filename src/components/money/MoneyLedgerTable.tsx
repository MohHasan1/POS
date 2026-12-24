import Link from 'next/link'
import { useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDate } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import type { MoneyLedgerRow } from '@/lib/money-types'
import type { MoneyAccount, MoneyPayment } from '@/payload-types'
import { MoneyPagination } from './MoneyPagination'
import { MoneyEntryActions } from './MoneyEntryActions'

const pageSize = 25

function RowDescription({ row, account, dictionary, money }: {
  row: MoneyLedgerRow
  account: MoneyAccount
  dictionary: Dictionary
  money: (value: number) => string
}) {
  const copy = dictionary.moneyLedger
  if (row.kind === 'credit') {
    return <Link className="text-primary hover:underline" href={`/credit-notes/${row.id}`}>
      {dictionary.invoiceCredit.title} · {row.number} · {money(row.adjustmentMinor)}
    </Link>
  }
  if (row.kind === 'opening') {
    return <>{copy.opening}{account.openingCashAccount && ` · ${copy[account.openingCashAccount]}`}</>
  }
  if (row.kind === 'addition') {
    const { description, cashAccount } = row.addition
    return <span className="whitespace-pre-line">{description}{cashAccount && ` · ${copy[cashAccount]}`}</span>
  }
  const { payment } = row
  const receipt = moneyRelationId(payment.receiptVoucher)
  return (
    <>
      {payment.note || payment.reference || (account.direction === 'owedToUs' ? copy.received : dictionary.amountPaid)}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {dictionary[`payment_${payment.paymentMethod}`]}
        {payment.note && payment.reference && <span>{payment.reference}</span>}
        {payment.paymentGroupId && <span>{copy.splitPayment}</span>}
        {receipt && <Link className="text-primary underline-offset-4 hover:underline" href={`/receipt-vouchers/${receipt}`}>
          {dictionary.receiptVouchers}
        </Link>}
      </div>
    </>
  )
}

function rowAmounts(row: MoneyLedgerRow) {
  if (row.kind === 'opening') return { added: row.amountMinor }
  if (row.kind === 'addition') return { added: row.addition.amountMinor }
  if (row.kind === 'payment') return { paid: row.payment.amountMinor }
  return { added: undefined, paid: undefined }
}

export function MoneyLedgerTable({ rows, account, dictionary, market, locale, money, onEdit, onVoid }: {
  rows: MoneyLedgerRow[]
  account: MoneyAccount
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  money: (value: number) => string
  onEdit?: (payment: MoneyPayment) => void
  onVoid: (row: MoneyLedgerRow) => void
}) {
  const [page, setPage] = useState(1)
  const pages = Math.ceil(rows.length / pageSize)
  const currentPage = Math.min(page, pages)
  const offset = (currentPage - 1) * pageSize
  const copy = dictionary.moneyLedger
  const paidLabel = account.direction === 'owedToUs' ? copy.received : dictionary.amountPaid
  const display = (value?: number) => value == null ? '—' : money(value)
  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 p-4 sm:px-5">
        <CardTitle>{dictionary.recordHistory}</CardTitle>
        {currentPage < pages && <Button variant="outline" size="sm" onClick={() => setPage(pages)}>{copy.latest}</Button>}
      </CardHeader>
      <CardContent className="p-0">
        <Table aria-label={dictionary.recordHistory}
          className="max-md:block md:[&_th]:px-3 md:[&_td]:px-3 md:[&_td]:py-3 md:[&_th:first-child]:pl-5 md:[&_td:first-child]:pl-5 md:[&_td:last-child]:pr-5">
          <TableHeader className="max-md:sr-only">
            <TableRow className="border-y bg-muted/70 hover:bg-muted/70">
              <TableHead>#</TableHead>
              <TableHead>{copy.description}</TableHead>
              <TableHead>{dictionary.date}</TableHead>
              <TableHead className="border-l text-right">{copy.added}</TableHead>
              <TableHead className="border-l text-right">{paidLabel}</TableHead>
              <TableHead className="border-l text-right">{copy.balance}</TableHead>
              <TableHead className="w-14"><span className="sr-only">{dictionary.actions}</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="max-md:block">
            {rows.slice(offset, offset + pageSize).map((row, index) => {
              const { added, paid } = rowAmounts(row)
              const voided = row.kind === 'opening' ? account.status === 'voided'
                : row.kind === 'addition' ? row.addition.status === 'voided'
                  : row.kind === 'payment' && row.payment.status === 'voided'
              const canChange = !voided && account.status === 'confirmed' && (row.kind === 'payment' || row.kind === 'addition')
              return (
                <TableRow key={row.id} className="border-border tabular-nums max-md:grid max-md:grid-cols-3 max-md:px-2 max-md:py-2">
                  <TableCell className="text-muted-foreground max-md:col-start-1 max-md:row-start-1">{offset + index + 1}</TableCell>
                  <TableCell className="whitespace-normal wrap-anywhere max-md:col-span-3 max-md:row-start-2 md:min-w-44 md:max-w-sm">
                    <RowDescription row={row} account={account} dictionary={dictionary} money={money} />
                    {voided && <p className="mt-1 text-xs text-muted-foreground">
                      <Badge variant="destructive">{dictionary.voided}</Badge> {row.voidReason}
                    </p>}
                  </TableCell>
                  <TableCell className="max-md:col-start-2 max-md:row-start-1 max-md:text-center">
                    {formatMarketDate(row.date, market, locale)}
                  </TableCell>
                  <TableCell className="text-right max-md:whitespace-normal max-md:text-left md:border-l">
                    <span className="block text-xs text-muted-foreground md:hidden">{copy.added}</span>
                    {voided ? <s>{display(added)}</s> : display(added)}
                  </TableCell>
                  <TableCell className="text-right max-md:whitespace-normal max-md:text-center md:border-l">
                    <span className="block text-xs text-muted-foreground md:hidden">{paidLabel}</span>
                    {voided ? <s>{display(paid)}</s> : display(paid)}
                  </TableCell>
                  <TableCell className="text-right font-semibold max-md:whitespace-normal md:border-l md:bg-muted/25">
                    <span className="block text-xs font-normal text-muted-foreground md:hidden">{copy.balance}</span>
                    {money(row.balanceMinor)}
                  </TableCell>
                  <TableCell className="text-right max-md:col-start-3 max-md:row-start-1">
                    {canChange && <MoneyEntryActions dictionary={dictionary} label={`#${offset + index + 1}`}
                      payment={row.kind === 'payment'} onVoid={() => onVoid(row)}
                      onEdit={row.kind === 'payment' && !row.payment.paymentGroupId && onEdit ? () => onEdit(row.payment) : undefined} />}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        {pages > 1 && <div className="border-t p-4 sm:px-5">
          <MoneyPagination dictionary={dictionary} page={currentPage} totalPages={pages} onPageChange={setPage} />
        </div>}
      </CardContent>
    </Card>
  )
}
