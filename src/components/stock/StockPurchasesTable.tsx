import Link from 'next/link'

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDate } from '@/lib/calendar'
import type { Dictionary, Locale } from '@/lib/localization'
import { getDocumentMarket, marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { StockPurchase } from '@/payload-types'

export function StockPurchasesTable({ records, balances, dictionary, locale }: {
  records: StockPurchase[]
  balances?: { record: StockPurchase; paid: number; remaining: number }[]
  dictionary: Dictionary
  locale: Locale
}) {
  const copy = dictionary.stock
  if (!records.length) return <p className="rounded-lg bg-muted/30 p-4 text-sm text-muted-foreground">{copy.noPurchases}</p>
  const byPurchase = new Map(balances?.map((balance) => [balance.record.id, balance]))
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{copy.purchaseNumber}</TableHead><TableHead>{dictionary.date}</TableHead>
          <TableHead>{copy.supplier}</TableHead><TableHead>{copy.supplierReference}</TableHead>
          <TableHead className="text-right">{dictionary.total}</TableHead>
          {balances && <>
            <TableHead className="text-right">{dictionary.amountPaid}</TableHead>
            <TableHead className="text-right">{dictionary.amountRemaining}</TableHead>
          </>}
        </TableRow>
      </TableHeader>
      <TableBody>{records.map((record) => {
        const market = getDocumentMarket(record)
        const displayLocale = marketLocale(market, locale)
        const money = (amount: number) => formatMoney(amount, market, displayLocale)
        const balance = byPurchase.get(record.id)
        return (
          <TableRow key={record.id}>
            <TableCell><Link className="font-medium underline underline-offset-4" href={`/stock/purchases/${record.id}`}>{record.number}</Link></TableCell>
            <TableCell>{formatMarketDate(record.supplierDate ?? record.postedAt, market, displayLocale)}</TableCell>
            <TableCell>{record.supplierName || '—'}</TableCell><TableCell>{record.reference || '—'}</TableCell>
            <TableCell className="text-right font-semibold tabular-nums">{money(record.totalMinor)}</TableCell>
            {balance && <>
              <TableCell className="text-right tabular-nums">{money(balance.paid)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(balance.remaining)}</TableCell>
            </>}
          </TableRow>
        )
      })}</TableBody>
    </Table>
  )
}
