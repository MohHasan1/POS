import Link from 'next/link'
import type { ReactNode } from 'react'

import { ActionGroups } from '@/components/ui/action-groups'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { invoicePaymentMethodLabel, invoicePaymentMethods } from '@/lib/invoice-payment-methods'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { moneyRecordHref, summarizeInvoicePayment } from '@/lib/money-accounts'
import type { MoneyAccountView } from '@/lib/money-types'
import type { Invoice } from '@/payload-types'
import type { getInvoiceReceiptSummary } from '@/services/cash-sale-review'
import type { InvoiceCreditContext } from '@/services/invoice-credits'

import { InvoicePaymentBadge } from './InvoicePaymentBadge'
import { InvoicePaymentMethod } from './InvoicePaymentMethod'

type InvoiceSummaryProps = {
  invoice: Invoice
  moneyAccount: MoneyAccountView | null
  receipts: Awaited<ReturnType<typeof getInvoiceReceiptSummary>>
  credit: InvoiceCreditContext | null
  dictionary: Dictionary
  market: MarketProfile
  locale: string
}

function SummaryField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

export function InvoiceSummary({ invoice, moneyAccount, receipts, credit, dictionary, market, locale }: InvoiceSummaryProps) {
  const account = moneyAccount?.account
  const receipt = receipts.editable
  const received = receipts.totals.cashMinor + receipts.totals.bankMinor
  const payment = credit?.tender ?? summarizeInvoicePayment(invoice, account, moneyAccount?.paidMinor, received || undefined)
  const { paidMinor, remainingMinor } = payment
  const status = remainingMinor === 0 ? 'paid' : paidMinor > 0 ? 'partial' : 'unpaid'
  const pending = Boolean(invoice.bankPending && remainingMinor > 0 && account?.status !== 'confirmed')
  const reversed = credit?.notes.length && credit.available.every(({ remaining }) => remaining.net <= 0 && remaining.vat <= 0)
  const methods = invoicePaymentMethods(
    receipts.totals,
    moneyAccount?.account.status === 'confirmed' ? moneyAccount.payments.flatMap(({ status, paymentMethod }) =>
      status === 'confirmed' ? [paymentMethod] : []) : [],
    credit?.replaces,
  )
  const employee = invoice.employeeSnapshot?.name
  const customer = account?.personSnapshot.name || invoice.customerSnapshotName || invoice.serviceBoardDetails?.customerName || invoice.buyer?.name
  const trackable = !credit && (!invoice.bankPending || !received)
  const moneyLink = `/money/owed-to-us?invoice=${encodeURIComponent(invoice.id)}`
  const linkStyle = buttonVariants({ variant: 'outline', size: 'sm' })

  return (
    <Card className="no-print space-y-3 px-4 py-3">
      <dl className="grid grid-cols-2 items-start gap-x-4 gap-y-3 sm:grid-cols-3 lg:flex lg:flex-wrap lg:gap-x-10">
        {employee && <SummaryField label={dictionary.employeeInvoiceAssignment}>{employee}</SummaryField>}
        {customer && <SummaryField label={dictionary.stock.customer}>{customer}</SummaryField>}
        <SummaryField label={dictionary.paymentStatus}>
          <InvoicePaymentBadge dictionary={dictionary} status={status} creditLabel={reversed ? dictionary.invoiceCredit.corrected : undefined} />
        </SummaryField>
        <SummaryField label={dictionary.paymentMethod}>{invoicePaymentMethodLabel(dictionary, methods, pending)}</SummaryField>
        {(account || status === 'partial') && (
          <SummaryField label={dictionary.amountPaid}>{formatMoney(paidMinor, market, locale)}</SummaryField>
        )}
        <SummaryField label={dictionary.invoiceOwedBalance}>{formatMoney(remainingMinor, market, locale)}</SummaryField>
      </dl>
      {(account || pending || trackable || (receipt && !credit)) && (
        <ActionGroups
          navigation={account
            ? <Link href={moneyRecordHref(account.id)} className={linkStyle}>{dictionary.viewMoneyRecord}</Link>
            : pending && <Link href="/reports/cash" className={linkStyle}>{dictionary.cashSummary.pendingReceipts}</Link>}
          actions={<>
            {account?.status === 'voided' && !credit && (
              <>
                <Badge variant="outline">{dictionary.voided}</Badge>
                <Link href={moneyLink} className={linkStyle}>{dictionary.restoreInvoiceBalance}</Link>
              </>
            )}
            {!account && trackable && <Link href={moneyLink} className={linkStyle}>{dictionary.trackAsOwed}</Link>}
            {receipt && !credit && (
              <InvoicePaymentMethod key={receipt.id} invoiceId={invoice.id} receipt={receipt}
                dictionary={dictionary} market={market} locale={locale} />
            )}
          </>}
        />
      )}
    </Card>
  )
}
