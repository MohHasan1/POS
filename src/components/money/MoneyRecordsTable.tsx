'use client'

import { ChevronDown, ChevronUp, Pencil, XCircle } from 'lucide-react'
import Link from 'next/link'
import { Fragment, useState } from 'react'

import { MoneyPaymentHistory } from '@/components/money/MoneyPaymentHistory'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableEmpty, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDate } from '@/lib/calendar'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatQuantity } from '@/lib/money'
import { moneyKindLabel, moneyRelationId } from '@/lib/money-accounts'
import type { MoneyAccountView, MoneyDirection } from '@/lib/money-types'
import type { MoneyPayment } from '@/payload-types'

export function MoneyRecordsTable({
  records, dictionary, direction, market, locale, money, onEdit, onPayment, onEditPayment, onVoidAccount, onVoidPayment,
}: {
  records: MoneyAccountView[]
  dictionary: Dictionary
  direction: MoneyDirection
  market: MarketProfile
  locale: string
  money: (amount: number) => string
  onEdit: (view: MoneyAccountView) => void
  onPayment: (view: MoneyAccountView, full: boolean) => void
  onEditPayment: (payment: MoneyPayment, remainingMinor: number) => void
  onVoidAccount: (view: MoneyAccountView) => void
  onVoidPayment: (payment: MoneyPayment) => void
}) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const date = (value: string) => formatMarketDate(value, market, locale)
  const statusLabels = {
    open: dictionary.moneyStatusOpen,
    overdue: dictionary.moneyStatusOverdue,
    paid: dictionary.moneyStatusPaid,
    voided: dictionary.voided,
  }

  return (
    <div className="min-w-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{dictionary.date}</TableHead>
            <TableHead>{dictionary.person}</TableHead>
            <TableHead>{dictionary.type}</TableHead>
            <TableHead className="text-right">{dictionary.originalAmount}</TableHead>
            <TableHead className="text-right">{dictionary.amountPaid}</TableHead>
            <TableHead className="text-right">{dictionary.amountRemaining}</TableHead>
            <TableHead>{dictionary.status}</TableHead>
            <TableHead className="text-right">{dictionary.actions}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {records.map((view) => {
            const { account, derivedStatus, paidMinor, payments, remainingMinor } = view
            const invoice = typeof account.invoice === 'string' ? undefined : account.invoice
            const purchase = typeof account.stockPurchase === 'string' ? undefined : account.stockPurchase
            const purchaseId = moneyRelationId(account.stockPurchase)
            const isExpanded = expanded === account.id
            const canEditRecord = account.status === 'confirmed' && !purchaseId && !view.credit
            return (
              <Fragment key={account.id}>
                <TableRow>
                  <TableCell className="whitespace-nowrap">
                    {date(account.recordDate)}
                    <span className="block text-xs text-muted-foreground">{account.recordNumber}</span>
                  </TableCell>
                  <TableCell>
                    <span className="font-medium">{account.personSnapshot.name}</span>
                    {account.personSnapshot.phone && <span className="block text-xs text-muted-foreground">{account.personSnapshot.phone}</span>}
                  </TableCell>
                  <TableCell>
                    {moneyKindLabel(account.kind, dictionary)}
                    {purchaseId && <Link className="block text-xs text-primary underline underline-offset-4" href={`/stock/purchases/${purchaseId}`}>{purchase?.reference || account.reference || dictionary.stock.purchase}</Link>}
                    {invoice && <Link className="block text-xs text-primary underline underline-offset-4" href={`/invoices/${invoice.id}`}>{invoice.invoiceNumber}</Link>}
                    {!purchaseId && account.reference && <span className="block text-xs text-muted-foreground">{account.reference}</span>}
                    {account.products?.map((row) => <span key={row.id} className="block text-xs text-muted-foreground">{row.productSnapshot.name} × {formatQuantity(row.quantityMilliunits, locale)}</span>)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {money(account.originalAmountMinor)}
                    {Boolean(view.credit?.reductionMinor) && <p className="text-xs text-muted-foreground">{dictionary.invoiceCredit.title} · {money(view.credit!.reductionMinor)}</p>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {money(paidMinor)}
                    {Boolean(view.credit?.carriedMinor) && <p className="text-xs text-muted-foreground">{dictionary.invoiceCredit.carried} · {money(view.credit!.carriedMinor)}</p>}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{money(remainingMinor)}</TableCell>
                  <TableCell>
                    <Badge variant={derivedStatus === 'overdue' ? 'warning' : derivedStatus === 'paid' ? 'success' : 'outline'}>
                      {statusLabels[derivedStatus]}
                    </Badge>
                    {account.dueDate && <span className="mt-1 block text-xs text-muted-foreground">{date(account.dueDate)}</span>}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button size="icon-sm" variant="ghost" title={dictionary.paymentHistory} aria-label={dictionary.paymentHistory}
                        aria-expanded={isExpanded} onClick={() => setExpanded(isExpanded ? null : account.id)}>
                        {isExpanded ? <ChevronUp /> : <ChevronDown />}
                      </Button>
                      {canEditRecord && <Button size="icon-sm" variant="ghost" title={dictionary.edit} aria-label={dictionary.edit}
                        onClick={() => onEdit(view)}><Pencil aria-hidden="true" /></Button>}
                      {account.status === 'confirmed' && remainingMinor > 0 && (
                        <>
                          <Button size="sm" variant="add" onClick={() => onPayment(view, false)}>{dictionary.addPayment}</Button>
                          <Button size="sm" variant="outline" onClick={() => onPayment(view, true)}>{dictionary.payFullAmount}</Button>
                        </>
                      )}
                      {canEditRecord && <Button size="icon-sm" variant="destructive" title={dictionary.void} aria-label={dictionary.void}
                        onClick={() => onVoidAccount(view)}><XCircle aria-hidden="true" /></Button>}
                    </div>
                  </TableCell>
                </TableRow>
                {isExpanded && (
                  <TableRow>
                    <TableCell colSpan={8} className="bg-muted/25">
                      <MoneyPaymentHistory payments={payments} dictionary={dictionary} money={money} date={date}
                        onEditAmount={!view.credit && direction === 'owedToUs' && account.status === 'confirmed'
                          ? (payment) => onEditPayment(payment, remainingMinor)
                          : undefined}
                        onVoid={view.credit ? undefined : onVoidPayment} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            )
          })}
          {records.length === 0 && <TableEmpty colSpan={8}>{dictionary.noMoneyRecords}</TableEmpty>}
        </TableBody>
      </Table>
    </div>
  )
}
