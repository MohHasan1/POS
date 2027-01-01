import Link from 'next/link'

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDate } from '@/lib/calendar'
import type { Dictionary, Locale } from '@/lib/localization'
import { marketLocale, type MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { StockPayment } from '@/services/stock-payments'

export function StockPaymentsTable({ dictionary, locale, market, payments }: {
  dictionary: Dictionary
  locale: Locale
  market: MarketProfile
  payments: StockPayment[]
}) {
  if (!payments.length) {
    return <p className="rounded-lg bg-muted/30 p-4 text-sm text-muted-foreground">{dictionary.stock.noPaymentsOnDate}</p>
  }
  const displayLocale = marketLocale(market, locale)
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{dictionary.paymentDate}</TableHead>
          <TableHead>{dictionary.stock.purchaseNumber}</TableHead>
          <TableHead>{dictionary.stock.supplier}</TableHead>
          <TableHead>{dictionary.paymentMethod}</TableHead>
          <TableHead>{dictionary.reference}</TableHead>
          <TableHead className="text-right">{dictionary.amountPaid}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {payments.map((payment) => (
          <TableRow key={payment.id}>
            <TableCell>{formatMarketDate(payment.paidOn, market, displayLocale)}</TableCell>
            <TableCell>
              <Link href={`/stock/purchases/${payment.purchaseId}`} className="font-medium underline underline-offset-4">
                {payment.purchaseNumber}
              </Link>
            </TableCell>
            <TableCell>{payment.supplier || '—'}</TableCell>
            <TableCell>
              {dictionary[`payment_${payment.method}`]}
              {payment.method === 'cash' && payment.registerMinor < payment.amountMinor &&
                <span className="block text-xs text-muted-foreground">
                  {dictionary.funding.registerAmount} {formatMoney(payment.registerMinor, market, displayLocale)}
                  {' · '}{dictionary.funding.outside} {formatMoney(payment.amountMinor - payment.registerMinor, market, displayLocale)}
                </span>}
            </TableCell>
            <TableCell>{payment.reference || payment.purchaseReference || '—'}</TableCell>
            <TableCell className="text-right font-semibold tabular-nums">{formatMoney(payment.amountMinor, market, displayLocale)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
