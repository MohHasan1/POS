import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import QRCode from 'qrcode'
import { cache } from 'react'

import { InvoiceBody } from '@/components/invoices/InvoiceBody'
import { InvoiceCreditPanel } from '@/components/invoices/InvoiceCreditPanel'
import { InvoiceCashCalculator } from '@/components/invoices/InvoiceCashCalculator'
import { InvoiceNavigation } from '@/components/invoices/InvoiceNavigation'
import { InvoicePaymentMethod } from '@/components/invoices/InvoicePaymentMethod'
import { PrintButton } from '@/components/invoices/PrintButton'
import { SimplifiedInvoiceTemplate } from '@/components/invoices/SimplifiedInvoiceTemplate'
import { StandardInvoiceTemplate } from '@/components/invoices/StandardInvoiceTemplate'
import { SalesInvoiceTemplate } from '@/components/invoices/SalesInvoiceTemplate'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { invoicePaymentMethodLabel, invoicePaymentMethods } from '@/lib/invoice-payment-methods'
import { creditEligible } from '@/lib/invoice-credit'
import { getDictionary } from '@/lib/localization'
import { readPosAccess, requirePosAccess } from '@/lib/require-pos-access'
import { getDocumentMarket, marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { summarizeInvoicePayment } from '@/lib/money-accounts'
import { cn } from '@/lib/utils'
import { getInvoiceReceiptSummary } from '@/services/cash-sale-review'
import { getAdjacentInvoiceIds, getInvoice } from '@/services/invoices'
import { getInvoiceCreditContext } from '@/services/invoice-credits'
import { getInvoiceMoneyAccount } from '@/services/money'
import { getCheckoutStockPurchase } from '@/services/stock'

const getPageInvoice = cache(getInvoice)

type InvoicePageProps = { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string | string[] }> }

export async function generateMetadata({ params }: InvoicePageProps): Promise<Metadata> {
  if (!(await readPosAccess()).unlocked) return { title: 'Invoice' }
  const { id } = await params
  const invoice = await getPageInvoice(id)
  return { title: { absolute: invoice?.invoiceNumber || 'Invoice' } }
}

export default async function InvoicePage({ params, searchParams }: InvoicePageProps) {
  const { id } = await params
  const query = await searchParams
  const search = (Array.isArray(query.q) ? query.q[0] : query.q)?.trim()
  await requirePosAccess(`/invoices/${encodeURIComponent(id)}`, query)
  const invoice = await getPageInvoice(id)
  if (!invoice) notFound()

  const [{ dictionary, locale }, moneyAccount, receipts, adjacent, stockPurchase, credit] = await Promise.all([
    getDictionary(),
    getInvoiceMoneyAccount(id),
    getInvoiceReceiptSummary(id),
    getAdjacentInvoiceIds(invoice, search),
    getCheckoutStockPurchase(id),
    creditEligible(invoice) ? getInvoiceCreditContext(invoice) : null,
  ])

  const invoiceMarket = getDocumentMarket(invoice)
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
  const saleReceipt = receipts.editable
  const receiptMinor = receipts.totals.cashMinor + receipts.totals.bankMinor
  const hasCredits = Boolean(credit && (credit.notes.length || credit.replaces))
  const payment = summarizeInvoicePayment(invoice, moneyAccount?.account, moneyAccount?.paidMinor, receiptMinor || undefined)
  const paidMinor = hasCredits && credit ? credit.tender.paidMinor : payment.paidMinor
  const remainingMinor = hasCredits && credit ? credit.tender.remainingMinor : payment.remainingMinor
  const paymentStatus = hasCredits ? remainingMinor === 0 ? 'paid' : paidMinor > 0 ? 'partial' : 'unpaid' : payment.status
  const bankPaymentPending = Boolean(invoice.bankPending && remainingMinor > 0 && moneyAccount?.account.status !== 'confirmed')
  const fullCredit = Boolean(credit?.notes.length && credit.available.every(({ remaining }) => remaining.net <= 0 && remaining.vat <= 0))
  const methods = invoicePaymentMethods(
    receipts.totals,
    moneyAccount?.account.status === 'confirmed' ? moneyAccount.payments.flatMap((payment) =>
      payment.status === 'confirmed' ? [payment.paymentMethod] : [],
    ) : [],
    credit?.replaces,
  )
  const paymentStatusLabel = fullCredit ? dictionary.invoiceCredit.corrected : paymentStatus === 'partial'
    ? dictionary.paymentStatusPartial
    : paymentStatus === 'unpaid'
      ? dictionary.paymentStatusUnpaid
      : dictionary.paymentStatusPaid

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap justify-between gap-2">
        <InvoiceNavigation {...adjacent} search={search} dictionary={dictionary} />
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          {stockPurchase && <Link href={`/stock/purchases/${encodeURIComponent(stockPurchase.id)}`} className={buttonVariants({ variant: 'outline' })}>
            {dictionary.stock.linkedPurchase} · {stockPurchase.number}
          </Link>}
          <Link href="/checkout" className={cn(buttonVariants({ variant: 'outline' }))}>
            {dictionary.returnToCheckout}
          </Link>
          <Link href="/service-board" className={cn(buttonVariants({ variant: 'outline' }))}>
            {dictionary.returnToServiceBoard}
          </Link>
          <PrintButton documentTitle={invoice.invoiceNumber} label={dictionary.print} />
        </div>
      </div>
      {invoice.entrySource === 'paperBackfill' && (
        <section className="no-print rounded-lg bg-amber-100 px-4 py-3 text-amber-950 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-semibold">{dictionary.historicalPaperSale}</p>
          <p className="mt-0.5 text-sm">{dictionary.historicalRecordNotice}</p>
        </section>
      )}
      {invoice.employeeSnapshot?.name && (
        <section className="no-print rounded-lg border bg-card px-4 py-3 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {dictionary.employeeInvoiceAssignment}
          </p>
          <p className="mt-1 font-semibold">{invoice.employeeSnapshot.name}</p>
        </section>
      )}
      {invoice.customerSnapshotName && !moneyAccount && (
        <section className="no-print rounded-lg bg-muted/50 px-4 py-3">
          <p className="text-xs text-muted-foreground">{dictionary.stock.customer}</p>
          <p className="mt-1 font-semibold">{invoice.customerSnapshotName}</p>
        </section>
      )}
      <section className="no-print rounded-lg bg-muted/50 px-4 py-3">
        <div className="flex items-center justify-between gap-3"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{dictionary.paymentStatus}</p><Badge variant={paymentStatus === 'unpaid' ? 'destructive' : 'secondary'} className={paymentStatus === 'partial' ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100' : paymentStatus === 'paid' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100' : undefined}>{paymentStatusLabel}</Badge></div>
        {moneyAccount ? (
          <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
            <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
              <span className="text-muted-foreground">{dictionary.person}</span>
              <span className="font-medium">{moneyAccount.account.personSnapshot.name}</span>
              <span className="text-muted-foreground">{dictionary.amountPaid}</span>
              <span className="font-medium tabular-nums">{formatMoney(paidMinor, invoiceMarket, marketLocale(invoiceMarket, locale))}</span>
              <span className="text-muted-foreground">{dictionary.amountRemaining}</span>
              <span className="font-semibold tabular-nums">{formatMoney(remainingMinor, invoiceMarket, marketLocale(invoiceMarket, locale))}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/money/owed-to-us?record=${encodeURIComponent(moneyAccount.account.recordNumber)}`}
                className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}
              >
                {dictionary.viewMoneyRecord}
              </Link>
              {!hasCredits && moneyAccount.derivedStatus === 'voided' && (
                <>
                  <Badge variant="outline">{dictionary.voided}</Badge>
                  <Link href={`/money/owed-to-us?invoice=${invoice.id}`} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
                    {dictionary.restoreInvoiceBalance}
                  </Link>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">{dictionary.invoiceOwedBalance}: {formatMoney(remainingMinor, invoiceMarket, marketLocale(invoiceMarket, locale))}</p>
            <div className="flex flex-wrap gap-2">
              {bankPaymentPending && (
                <Link href="/reports/cash" className={buttonVariants({ variant: 'outline', size: 'sm' })}>{dictionary.cashSummary.pendingReceipts}</Link>
              )}
              {!hasCredits && !(invoice.bankPending && receiptMinor > 0) && (
                <Link href={`/money/owed-to-us?invoice=${invoice.id}`} className={buttonVariants({ variant: 'outline', size: 'sm' })}>{dictionary.trackAsOwed}</Link>
              )}
            </div>
          </div>
        )}
        {!hasCredits && saleReceipt ? (
          <InvoicePaymentMethod key={saleReceipt.id} invoiceId={invoice.id} receipt={saleReceipt}
            dictionary={dictionary} market={invoiceMarket} locale={marketLocale(invoiceMarket, locale)}
            bankPaymentPending={bankPaymentPending} />
        ) : (
          <p className="mt-3 text-sm">
            <span className="text-muted-foreground">{dictionary.paymentMethod}</span>
            <span className="ml-2 font-medium">{invoicePaymentMethodLabel(dictionary, methods, bankPaymentPending)}</span>
          </p>
        )}
      </section>
      {credit && <InvoiceCreditPanel invoice={invoice} credit={credit} dictionary={dictionary} locale={marketLocale(invoiceMarket, locale)} />}
      {invoice.totalMinor > 0 && !hasCredits && (
        <InvoiceCashCalculator key={invoice.id} totalMinor={invoice.totalMinor} market={invoiceMarket} dictionary={dictionary} locale={locale} />
      )}
      {customerInvoice}
    </div>
  )
}
