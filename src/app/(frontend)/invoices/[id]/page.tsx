import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import QRCode from 'qrcode'
import { cache } from 'react'

import { InvoiceBody } from '@/components/invoices/InvoiceBody'
import { HistoricalSaleDateDialog } from '@/components/invoices/HistoricalSaleDateDialog'
import { HistoricalSaleNumberDialog } from '@/components/invoices/HistoricalSaleNumberDialog'
import { InvoiceCreditPanel } from '@/components/invoices/InvoiceCreditPanel'
import { InvoiceCashCalculator } from '@/components/invoices/InvoiceCashCalculator'
import { InvoiceNavigation } from '@/components/invoices/InvoiceNavigation'
import { InvoiceSummary } from '@/components/invoices/InvoiceSummary'
import { PrintButton } from '@/components/invoices/PrintButton'
import { SimplifiedInvoiceTemplate } from '@/components/invoices/SimplifiedInvoiceTemplate'
import { StandardInvoiceTemplate } from '@/components/invoices/StandardInvoiceTemplate'
import { SalesInvoiceTemplate } from '@/components/invoices/SalesInvoiceTemplate'
import { DocumentPreview } from '@/components/layout/DocumentPreview'
import { buttonVariants } from '@/components/ui/button'
import { ActionGroups } from '@/components/ui/action-groups'
import { formatMarketDate, todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { canMoveSalePayment } from '@/lib/historical-sale-date'
import { invoiceDateBounds, invoiceHistoryQuery, type InvoiceHistoryParams } from '@/lib/invoice-history'
import { invoicePaymentMethodLabel } from '@/lib/invoice-payment-methods'
import { creditEligible } from '@/lib/invoice-credit'
import { getDictionary } from '@/lib/localization'
import { readPosAccess, requirePosAccess } from '@/lib/require-pos-access'
import { getDocumentMarket, marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { cn } from '@/lib/utils'
import { getInvoiceReceiptSummary } from '@/services/cash-sale-review'
import { getAdjacentInvoiceIds, getInvoice } from '@/services/invoices'
import { getInvoiceCreditContext } from '@/services/invoice-credits'
import { getInvoiceMoneyAccount } from '@/services/money'
import { getCheckoutStockPurchase } from '@/services/stock'

const getPageInvoice = cache(getInvoice)

type InvoicePageProps = { params: Promise<{ id: string }>; searchParams: Promise<InvoiceHistoryParams> }

export async function generateMetadata({ params }: InvoicePageProps): Promise<Metadata> {
  if (!(await readPosAccess()).unlocked) return { title: 'Invoice' }
  const { id } = await params
  const invoice = await getPageInvoice(id)
  return { title: { absolute: invoice?.invoiceNumber || 'Invoice' } }
}

export default async function InvoicePage({ params, searchParams }: InvoicePageProps) {
  const { id } = await params
  const query = await searchParams
  const filter = invoiceHistoryQuery(query)
  await requirePosAccess(`/invoices/${encodeURIComponent(id)}`, query)
  const invoice = await getPageInvoice(id)
  if (!invoice) notFound()
  const invoiceMarket = getDocumentMarket(invoice)

  const [{ dictionary, locale }, moneyAccount, receipts, adjacent, stockPurchase, credit] = await Promise.all([
    getDictionary(),
    getInvoiceMoneyAccount(id),
    getInvoiceReceiptSummary(id),
    getAdjacentInvoiceIds(invoice, filter.search, invoiceDateBounds(filter, invoiceMarket), filter.sort),
    getCheckoutStockPurchase(id),
    creditEligible(invoice) ? getInvoiceCreditContext(invoice) : null,
  ])

  const originalDate = toMarketDateInput(invoice.issuedAt, invoiceMarket)
  const displayLocale = marketLocale(invoiceMarket, locale)
  const saudiPastSale = invoice.entrySource === 'paperBackfill' && invoiceMarket.taxMode === 'saudiVat'
  const qrDataURL = !saudiPastSale && invoice.qrPayload
    ? await QRCode.toDataURL(invoice.qrPayload, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 220,
      })
    : undefined
  const customerInvoice =
    saudiPastSale ? (
      <InvoiceBody invoice={invoice} standard={false} />
    ) : invoice.invoiceType === 'sales' ? (
      <SalesInvoiceTemplate invoice={invoice} />
    ) : invoice.invoiceType === 'simplified' ? (
      <SimplifiedInvoiceTemplate invoice={invoice} qrDataURL={qrDataURL || ''} />
    ) : (
      <StandardInvoiceTemplate invoice={invoice} qrDataURL={qrDataURL} />
    )
  const relatedCredit = credit && (credit.notes.length || credit.replaces) ? credit : null
  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap justify-between gap-2">
        <InvoiceNavigation {...adjacent} filter={filter} dictionary={dictionary} />
        <ActionGroups className="ml-auto justify-end" navigation={<>
          {stockPurchase && <Link href={`/stock/purchases/${encodeURIComponent(stockPurchase.id)}`} className={buttonVariants({ variant: 'outline' })}>
            {dictionary.stock.linkedPurchase} · {stockPurchase.number}
          </Link>}
          <Link href="/checkout" className={cn(buttonVariants({ variant: 'outline' }))}>
            {dictionary.returnToCheckout}
          </Link>
          <Link href="/service-board" className={cn(buttonVariants({ variant: 'outline' }))}>
            {dictionary.returnToServiceBoard}
          </Link>
        </>} actions={<PrintButton documentTitle={invoice.invoiceNumber} label={dictionary.print} />} />
      </div>
      {invoice.entrySource === 'paperBackfill' && (
        <section className="no-print flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-100 px-4 py-3 text-amber-950 dark:bg-amber-950 dark:text-amber-200">
          <div>
            <p className="font-semibold">
              {dictionary.historicalPaperSale} · {formatMarketDate(invoice.issuedAt, invoiceMarket, displayLocale)}
            </p>
            <p className="mt-0.5 text-sm">{dictionary.historicalRecordNotice}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <HistoricalSaleDateDialog
              invoiceId={invoice.id}
              originalDate={originalDate}
              today={todayDateInput(invoiceMarket)}
              dictionary={dictionary}
              payments={moneyAccount?.account.status === 'confirmed' ? moneyAccount.payments
                .filter((payment) => canMoveSalePayment(payment, originalDate, invoiceMarket))
                .map((payment) => ({
                  id: payment.id,
                  label: `${formatMoney(payment.amountMinor, invoiceMarket, displayLocale)} · ${invoicePaymentMethodLabel(dictionary, [payment.paymentMethod])}`,
                })) : []}
            />
            <HistoricalSaleNumberDialog invoiceId={invoice.id} originalNumber={invoice.invoiceNumber} dictionary={dictionary} />
          </div>
        </section>
      )}
      <InvoiceSummary invoice={invoice} moneyAccount={moneyAccount} receipts={receipts}
        credit={relatedCredit} dictionary={dictionary} market={invoiceMarket} locale={displayLocale} />
      {credit && <InvoiceCreditPanel invoice={invoice} credit={credit} dictionary={dictionary} locale={displayLocale} />}
      {invoice.totalMinor > 0 && !relatedCredit && (
        <InvoiceCashCalculator key={invoice.id} totalMinor={invoice.totalMinor} vatMinor={invoice.vatMinor ?? 0}
          market={invoiceMarket} dictionary={dictionary} locale={locale} />
      )}
      <DocumentPreview label={invoice.invoiceNumber}>{customerInvoice}</DocumentPreview>
    </div>
  )
}
