import { Search } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { Button, buttonVariants } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { invoicePaymentMethodLabel } from '@/lib/invoice-payment-methods'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { formatMarketDate, formatMarketDateTime } from '@/lib/calendar'
import { getDocumentMarket, marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import { getInvoices } from '@/services/invoices'
import { getInvoicePaymentSummaries } from '@/services/money'
import { getMarketContext } from '@/services/settings'

export const metadata: Metadata = { title: 'Invoices' }

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>
}) {
  const query = await searchParams
  await requirePosAccess('/invoices', query)
  const q = (Array.isArray(query.q) ? query.q[0] : query.q)?.trim() ?? ''
  const [{ dictionary, locale }, invoices, { profile }] = await Promise.all([
    getDictionary(),
    getInvoices(q),
    getMarketContext(),
  ])
  const paymentSummaries = await getInvoicePaymentSummaries(invoices, { includeMethods: true })
  const showNet = profile.taxMode === 'saudiVat'

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{dictionary.invoices}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{dictionary.invoiceHistoryDescription}</p>
        </div>
        {showNet && <Link href="/credit-notes" className={buttonVariants({ variant: 'outline' })}>{dictionary.invoiceCredit.titlePlural}</Link>}
      </header>
      <section className="rounded-lg border bg-background">
        <form className="flex gap-2 border-b p-3" role="search">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground" aria-hidden="true" />
            <Input className="pl-8" defaultValue={q} name="q" placeholder={`${dictionary.invoiceNumber} / ${dictionary.paperReference}`} />
          </div>
          <Button variant="outline" type="submit">{dictionary.search}</Button>
        </form>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{dictionary.invoiceNumber}</TableHead>
              <TableHead>{dictionary.date}</TableHead>
              <TableHead>{dictionary.type}</TableHead>
              <TableHead>{dictionary.employee}</TableHead>
              {showNet && <TableHead className="text-right">{dictionary.totalExcludingVat}</TableHead>}
              <TableHead className="text-right">{dictionary.total}</TableHead>
              <TableHead>{dictionary.paymentMethod}</TableHead>
              <TableHead>{dictionary.paymentStatus}</TableHead>
              <TableHead className="text-right">{dictionary.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.map((invoice) => {
              const market = getDocumentMarket(invoice)
              const dateLocale = marketLocale(market, locale)
              const payment = paymentSummaries.get(invoice.id)!
              const paymentLabel = payment.status === 'partial' ? dictionary.paymentStatusPartial : payment.status === 'unpaid' ? dictionary.paymentStatusUnpaid : dictionary.paymentStatusPaid
              return <TableRow key={invoice.id}>
                <TableCell>
                  <p className="font-medium">{invoice.invoiceNumber}</p>
                  {invoice.externalReference && (
                    <p className="text-xs text-muted-foreground">{invoice.externalReference}</p>
                  )}
                </TableCell>
                <TableCell>
                  {invoice.issuedAtPrecision === 'dateOnly'
                    ? formatMarketDate(invoice.issuedAt, market, dateLocale)
                    : formatMarketDateTime(invoice.issuedAt, market, dateLocale)}
                </TableCell>
                <TableCell>{invoice.entrySource === 'paperBackfill' ? dictionary.historicalPaperSale : invoice.invoiceType === 'sales' ? dictionary.salesInvoice : invoice.invoiceType === 'simplified' ? dictionary.simplifiedInvoice : dictionary.standardInvoice}</TableCell>
                <TableCell>{invoice.employeeSnapshot?.name || '—'}</TableCell>
                {showNet && (
                  <TableCell className="text-right tabular-nums">
                    {formatMoney(invoice.totalMinor - (invoice.vatMinor ?? 0), market, dateLocale)}
                  </TableCell>
                )}
                <TableCell className="text-right tabular-nums">{formatMoney(invoice.totalMinor, market, dateLocale)}</TableCell>
                <TableCell className="whitespace-normal">
                  {invoicePaymentMethodLabel(dictionary, payment.methods, payment.bankPaymentPending)}
                </TableCell>
                <TableCell><Badge variant={payment.status === 'unpaid' ? 'destructive' : 'secondary'} className={payment.status === 'partial' ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100' : payment.status === 'paid' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100' : undefined}>{payment.fullyCredited ? dictionary.invoiceCredit.corrected : paymentLabel}</Badge>{Boolean(payment.creditedMinor) && !payment.fullyCredited && <p className="mt-1 text-xs text-muted-foreground">{dictionary.invoiceCredit.partiallyCredited}</p>}{payment.remainingMinor > 0 && <p className="mt-1 text-xs tabular-nums text-muted-foreground">{formatMoney(payment.remainingMinor, market, dateLocale)}</p>}</TableCell>
                <TableCell className="text-right">
                  <Link href={{ pathname: `/invoices/${encodeURIComponent(invoice.id)}`, query: q ? { q } : undefined }}
                    className={cn(buttonVariants({ size: 'sm', variant: 'outline' }))}>{dictionary.open}</Link>
                </TableCell>
              </TableRow>
            })}
            {invoices.length === 0 && (
              <TableRow><TableCell colSpan={showNet ? 9 : 8} className="h-24 text-center text-muted-foreground">{dictionary.noInvoices}</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </section>
    </div>
  )
}
