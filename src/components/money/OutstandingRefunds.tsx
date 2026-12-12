import Link from 'next/link'

import { RecordRefundDialog } from '@/components/invoices/RecordRefundDialog'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { Dictionary } from '@/lib/localization'
import { MARKET_PROFILES } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { getOutstandingRefunds } from '@/services/invoice-credits'

export function OutstandingRefunds({ refunds, dictionary, locale }: {
  refunds: Awaited<ReturnType<typeof getOutstandingRefunds>>
  dictionary: Dictionary
  locale: string
}) {
  if (!refunds.length) return null
  const copy = dictionary.invoiceCredit
  const money = (amount: number) => formatMoney(amount, MARKET_PROFILES.SA, locale)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{copy.pendingRefunds} · {money(refunds.reduce((sum, row) => sum + row.remaining, 0))}</CardTitle>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{copy.title}</TableHead>
              <TableHead>{dictionary.invoiceNumber}</TableHead>
              <TableHead>{dictionary.stock.customer}</TableHead>
              <TableHead className="text-right">{copy.refundDue}</TableHead>
              <TableHead className="text-right">{dictionary.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {refunds.map((row) => (
              <TableRow key={row.id}>
                <TableCell><Link href={`/credit-notes/${row.id}`} className="text-primary underline underline-offset-4">{row.number}</Link></TableCell>
                <TableCell><Link href={`/invoices/${row.invoiceId}`} className="underline underline-offset-4">{row.invoiceNumber}</Link></TableCell>
                <TableCell>{row.customer || '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{money(row.remaining)}</TableCell>
                <TableCell className="text-right"><RecordRefundDialog noteId={row.id} remaining={row.remaining} dictionary={dictionary} locale={locale} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
