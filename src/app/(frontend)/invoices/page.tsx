import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'

import { buttonVariants } from '@/components/ui/button'
import { InvoiceHistoryFilters } from '@/components/invoices/InvoiceHistoryFilters'
import { InvoicePaymentBadge } from '@/components/invoices/InvoicePaymentBadge'
import { InvoiceSortHeader } from '@/components/invoices/InvoiceSortHeader'
import { PageHeader } from '@/components/layout/PageHeader'
import { Pagination } from '@/components/ui/pagination'
import {
  Table,
  TableEmpty,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { invoicePaymentMethodLabel } from '@/lib/invoice-payment-methods'
import { invoiceDateBounds, invoiceHistoryHref, invoiceHistoryQuery, type InvoiceHistoryParams } from '@/lib/invoice-history'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { formatMarketDate, formatMarketDateTime, todayDateInput } from '@/lib/calendar'
import { getDocumentMarket, marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import { getInvoiceHistory } from '@/services/invoices'
import { getInvoicePaymentSummaries } from '@/services/money'
import { getMarketContext } from '@/services/settings'

export const metadata: Metadata = { title: 'Invoices' }

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<InvoiceHistoryParams>
}) {
  const query = await searchParams
  await requirePosAccess('/invoices', query)
  const filter = invoiceHistoryQuery(query)
  const [{ dictionary, locale }, { profile }] = await Promise.all([getDictionary(), getMarketContext()])
  const history = await getInvoiceHistory(filter.search, filter.page, invoiceDateBounds(filter, profile), filter.sort)
  const { docs: invoices, totalPages } = history
  const currentPage = history.page ?? 1
  if (query.page !== undefined && query.page !== String(currentPage)) {
    redirect(invoiceHistoryHref({ ...filter, page: currentPage }))
  }
  const paymentSummaries = await getInvoicePaymentSummaries(invoices, { includeMethods: true })
  const showNet = profile.taxMode === 'saudiVat'

  return (
    <div className="space-y-5">
      <PageHeader title={dictionary.invoices} description={dictionary.invoiceHistoryDescription}
        navigation={showNet && <Link href="/credit-notes" className={buttonVariants({ variant: 'outline' })}>{dictionary.invoiceCredit.titlePlural}</Link>} />
      <section className="rounded-lg border bg-background">
        <InvoiceHistoryFilters key={invoiceHistoryHref(filter)} filter={filter} dictionary={dictionary} today={todayDateInput(profile)} />
        <Table>
          <TableHeader>
            <TableRow>
              <InvoiceSortHeader filter={filter} sort="number" label={dictionary.invoiceNumber} />
              <InvoiceSortHeader filter={filter} sort="date" label={dictionary.date} />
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
                <TableCell>
                  <InvoicePaymentBadge dictionary={dictionary} status={payment.status}
                    creditLabel={payment.fullyCredited ? dictionary.invoiceCredit.corrected : undefined} />
                  {Boolean(payment.creditedMinor) && !payment.fullyCredited && (
                    <p className="mt-1 text-xs text-muted-foreground">{dictionary.invoiceCredit.partiallyCredited}</p>
                  )}
                  {payment.remainingMinor > 0 && (
                    <p className="mt-1 text-xs tabular-nums text-muted-foreground">{formatMoney(payment.remainingMinor, market, dateLocale)}</p>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  <Link href={invoiceHistoryHref(filter, invoice.id)}
                    className={cn(buttonVariants({ size: 'sm', variant: 'outline' }))}>{dictionary.open}</Link>
                </TableCell>
              </TableRow>
            })}
            {invoices.length === 0 && (
              <TableEmpty colSpan={showNet ? 9 : 8}>{dictionary.noInvoices}</TableEmpty>
            )}
          </TableBody>
        </Table>
      </section>
      <Pagination dictionary={dictionary} locale={locale} page={currentPage} total={totalPages}
        href={(nextPage) => invoiceHistoryHref({ ...filter, page: nextPage })} />
    </div>
  )
}
