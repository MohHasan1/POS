import { Pencil, Package } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDate } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import { additionDescription, isVoidedMoneyRow, moneyLedgerAmounts } from '@/lib/money-ledger'
import type { EditableMoneyRow, MoneyLedgerRow } from '@/lib/money-types'
import type { MoneyAccount } from '@/payload-types'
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
    if (account.stockPurchase) return <p className="whitespace-pre-line">{account.note}</p>
    return <>
      {account.note && <p className="whitespace-pre-line">{account.note}</p>}
      <span className={account.note ? 'text-xs text-muted-foreground' : undefined}>
        {copy.opening}{account.openingCashAccount && ` · ${copy[account.openingCashAccount]}`}
      </span>
    </>
  }
  if (row.kind === 'addition') {
    const { cashAccount } = row.addition
    const description = additionDescription(row.addition)
    return <p className="whitespace-pre-line">{description}{cashAccount && ` · ${copy[cashAccount]}`}</p>
  }
  const { payment } = row
  const receipt = moneyRelationId(payment.receiptVoucher)
  return (
    <>
      <span className="whitespace-pre-line">
        {payment.note || payment.reference || (account.direction === 'owedToUs' ? copy.received : dictionary.amountPaid)}
      </span>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {dictionary[`payment_${payment.paymentMethod}`]}
        {payment.note && payment.reference && <span>{payment.reference}</span>}
        {payment.excludeFromCash && <span>{dictionary.funding.pendingAmount}</span>}
        {account.direction === 'weOwe' && payment.paymentMethod === 'cash' && !payment.excludeFromCash && payment.registerMinor != null &&
          payment.registerMinor < payment.amountMinor && <span>
            {dictionary.funding.registerAmount} {money(payment.registerMinor)} · {dictionary.funding.outside} {money(payment.amountMinor - payment.registerMinor)}
          </span>}
        {account.direction === 'weOwe' && <span>
          {row.amountLock === 'expense' ? dictionary.funding.linked : payment.affectsProfit
            ? dictionary.funding.affectsProfit + ' · ' + money(payment.profitExpenseMinor ?? 0)
            : dictionary.funding.noProfit}
        </span>}
        {payment.paymentGroupId && <span>{copy.splitPayment}</span>}
        {receipt && <Link className="text-primary underline-offset-4 hover:underline" href={`/receipt-vouchers/${receipt}`}>
          {dictionary.receiptVouchers}
        </Link>}
      </div>
    </>
  )
}

export function MoneyLedgerTable({ rows, account, dictionary, market, locale, money, onEdit, onVoid }: {
  rows: MoneyLedgerRow[]
  account: MoneyAccount
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  money: (value: number) => string
  onEdit: (row: EditableMoneyRow, number: number) => void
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
          className="max-md:block md:border-collapse md:[&_th]:px-3 md:[&_td]:px-3 md:[&_td]:py-3 md:[&_th:first-child]:pl-5 md:[&_td:first-child]:pl-5 md:[&_td:last-child]:pr-5">
          <TableHeader className="max-md:sr-only">
            <TableRow className="border-y border-border bg-muted/70 hover:bg-muted/70">
              <TableHead>#</TableHead>
              <TableHead>{copy.description}</TableHead>
              <TableHead>{dictionary.date}</TableHead>
              <TableHead className="border-l border-border text-right">{copy.added}</TableHead>
              <TableHead className="border-l border-border text-right">{paidLabel}</TableHead>
              <TableHead className="border-l border-border text-right">{copy.balance}</TableHead>
              <TableHead className="w-24"><span className="sr-only">{dictionary.actions}</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="max-md:block [&_tr:last-child]:border-b-0">
            {rows.slice(offset, offset + pageSize).map((row, index) => {
              const { added, paid } = moneyLedgerAmounts(row)
              const voided = isVoidedMoneyRow(row, account.status)
              const canChange = !voided && account.status === 'confirmed' && row.kind !== 'credit'
              const number = offset + index + 1
              const purchase = row.kind === 'opening' ? account.stockPurchase
                : row.kind === 'addition' ? row.addition.stockPurchase : undefined
              const purchaseId = moneyRelationId(purchase)
              return (
                <TableRow key={row.id} className="border-border tabular-nums max-md:grid max-md:grid-cols-3 max-md:px-2 max-md:py-2 max-md:gap-y-1">
                  <TableCell className="text-muted-foreground max-md:col-start-1 max-md:row-start-1">{number}</TableCell>
                  <TableCell className="whitespace-normal wrap-anywhere max-md:col-span-3 max-md:row-start-2 max-md:border-b max-md:pb-3 md:min-w-44 md:max-w-sm">
                    {purchaseId && <Link className="inline-block font-medium text-primary hover:underline" href={`/stock/purchases/${purchaseId}`}>
                      {typeof purchase === 'object' ? purchase?.number : dictionary.stock.purchase}
                    </Link>}
                    <RowDescription row={row} account={account} dictionary={dictionary} money={money} />
                    {voided && <p className="mt-1 text-xs text-muted-foreground">
                      <Badge variant="destructive">{dictionary.voided}</Badge> {row.voidReason}
                    </p>}
                  </TableCell>
                  <TableCell className="max-md:col-start-2 max-md:row-start-1 max-md:text-center">
                    {formatMarketDate(row.date, market, locale)}
                  </TableCell>
                  <TableCell className="text-right max-md:whitespace-normal max-md:text-left md:border-l border-border">
                    <span className="block text-xs text-muted-foreground md:hidden">{copy.added}</span>
                    {voided ? <s>{display(added)}</s> : display(added)}
                  </TableCell>
                  <TableCell className="text-right max-md:whitespace-normal max-md:text-center md:border-l border-border">
                    <span className="block text-xs text-muted-foreground md:hidden">{paidLabel}</span>
                    {voided ? <s>{display(paid)}</s> : display(paid)}
                  </TableCell>
                  <TableCell className="text-right font-semibold max-md:whitespace-normal md:border-l border-border md:bg-muted/25">
                    <span className="block text-xs font-normal text-muted-foreground md:hidden">{copy.balance}</span>
                    {money(row.balanceMinor)}
                  </TableCell>
                  <TableCell className="text-right max-md:col-start-3 max-md:row-start-1">
                    {canChange && <div className="flex items-center justify-end gap-1">
                      {purchaseId && <Link href={`/stock/purchases/${purchaseId}?edit=1`}
                        className={buttonVariants({ variant: 'ghost', size: 'icon' })} title={dictionary.purchaseDetails.editPurchase}
                        aria-label={`${dictionary.purchaseDetails.editPurchase} · #${number}`}>
                        <Package aria-hidden="true" />
                      </Link>}
                      <Button type="button" variant="ghost" size="icon" title={copy.editEntry}
                        aria-label={`${copy.editEntry} · #${number}`} onClick={() => onEdit(row, number)}>
                        <Pencil aria-hidden="true" />
                      </Button>
                      {!purchaseId && row.kind !== 'opening' && <MoneyEntryActions dictionary={dictionary} label={`#${number}`}
                        onVoid={() => onVoid(row)} />}
                    </div>}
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
