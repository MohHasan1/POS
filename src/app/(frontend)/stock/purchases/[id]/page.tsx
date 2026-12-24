import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PrintButton } from '@/components/invoices/PrintButton'
import { NavigationButtonLink, buttonVariants } from '@/components/ui/button'
import { ActionGroups } from '@/components/ui/action-groups'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMarketDate } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { getDocumentMarket, marketLocale } from '@/lib/market'
import { moneyRecordHref } from '@/lib/money-accounts'
import { formatMoney } from '@/lib/money'
import { requirePosAccess } from '@/lib/require-pos-access'
import { purchaseLineTotal } from '@/lib/stock'
import { getShopSettings } from '@/services/settings'
import { getStockPurchase } from '@/services/stock'

export default async function PurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await requirePosAccess(`/stock/purchases/${id}`)
  const [{ dictionary, locale }, purchase, settings] = await Promise.all([getDictionary(), getStockPurchase(id), getShopSettings()])
  if (!purchase) notFound()
  const { record, account, paid, remaining } = purchase
  const invoiceId = typeof record.checkoutInvoice === 'string' ? record.checkoutInvoice : record.checkoutInvoice?.id
  const market = getDocumentMarket(record)
  const displayLocale = marketLocale(market, locale)
  const copy = dictionary.stock
  const money = (value: number) => formatMoney(value, market, displayLocale, true)
  const date = (value: string) => formatMarketDate(value, market, displayLocale)
  return (
    <div className="report-print mx-auto max-w-5xl space-y-4">
      <ActionGroups className="no-print justify-end" navigation={<>
        <NavigationButtonLink href="/stock/restock">{copy.restock}</NavigationButtonLink>
        <Link href="/stock" className={buttonVariants({ variant: 'outline' })}>{copy.title}</Link>
        <Link href="/stock/purchases" className={buttonVariants({ variant: 'outline' })}>{copy.purchases}</Link>
        {invoiceId && <Link href={`/invoices/${encodeURIComponent(invoiceId)}`} className={buttonVariants({ variant: 'outline' })}>{copy.linkedSale}</Link>}
        {account && <Link className={buttonVariants({ variant: 'outline' })} href={moneyRecordHref(account.id)}>{copy.payable}</Link>}
      </>} actions={<PrintButton label={copy.printPurchase} documentTitle={record.number} />} />
      <article className="space-y-5 rounded-xl bg-card p-5 shadow-sm sm:p-7 print:rounded-none print:p-0 print:shadow-none">
        <header className="flex flex-wrap justify-between gap-4 border-b pb-4">
          <div>
            <p className="text-sm text-muted-foreground">{settings.displayName || settings.sellerNameEnglish}</p>
            <h1 className="text-2xl font-semibold tracking-tight">{copy.purchase}</h1>
          </div>
          <div><p className="font-semibold">{record.number}</p><p className="text-sm">{date(record.postedAt)} · {market.currencyCode}</p></div>
        </header>
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          {record.supplierName && <div><dt className="text-muted-foreground">{copy.supplier}</dt><dd>{record.supplierName}</dd></div>}
          {record.reference && <div><dt className="text-muted-foreground">{copy.supplierReference}</dt><dd>{record.reference}</dd></div>}
          {record.supplierDate && <div><dt className="text-muted-foreground">{copy.supplierDate}</dt><dd>{date(record.supplierDate)}</dd></div>}
        </dl>
        <Table>
          <TableHeader><TableRow>
            <TableHead>{dictionary.products}</TableHead><TableHead>{copy.unit}</TableHead><TableHead className="text-right">{dictionary.quantity}</TableHead>
            <TableHead className="text-right">{copy.pieces}</TableHead><TableHead className="text-right">{copy.unitPrice}</TableHead>
            <TableHead className="text-right">{dictionary.total}</TableHead>
          </TableRow></TableHeader>
          <TableBody>{record.items.map((row) => (
            <TableRow key={row.id ?? row.productName + ':' + row.unitKey}>
              <TableCell>{row.productName}{row.sku && <span className="block text-xs text-muted-foreground">{row.sku}</span>}</TableCell>
              <TableCell>{row.unitName}</TableCell>
              <TableCell className="text-right tabular-nums">{row.quantity}</TableCell>
              <TableCell className="text-right tabular-nums">{row.quantity * row.piecesPerUnit}</TableCell>
              <TableCell className="text-right tabular-nums">{row.lineTotalMinor != null && row.quantity * row.unitPriceMinor !== row.lineTotalMinor && '≈ '}{money(row.unitPriceMinor)}</TableCell>
              <TableCell className="text-right tabular-nums">{money(purchaseLineTotal(row))}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
        <dl className="ml-auto grid max-w-md grid-cols-[1fr_auto] gap-x-5 gap-y-2 text-sm tabular-nums">
          <dt className="font-semibold">{dictionary.total}</dt><dd className="text-right font-semibold">{money(record.totalMinor)}</dd>
          {record.excludedVatMinor > 0 && <><dt>{copy.excludedVat}</dt><dd className="text-right">{money(record.excludedVatMinor)}</dd></>}
          <dt>{dictionary.amountPaid}</dt><dd className="text-right">{money(paid)}</dd>
          <dt>{dictionary.amountRemaining}</dt><dd className="text-right">{money(remaining)}</dd>
        </dl>
        {record.note && <p className="whitespace-pre-wrap border-t pt-3 text-sm">{record.note}</p>}
      </article>
    </div>
  )
}
