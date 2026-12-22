import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import QRCode from 'qrcode'

import { CreditNoteDocument } from '@/components/invoices/CreditNoteDocument'
import { PrintButton } from '@/components/invoices/PrintButton'
import { RecordRefundDialog } from '@/components/invoices/RecordRefundDialog'
import { DocumentPreview } from '@/components/layout/DocumentPreview'
import { buttonVariants } from '@/components/ui/button'
import { ActionGroups } from '@/components/ui/action-groups'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { formatMarketDateTime } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { MARKET_PROFILES, marketLocale } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getCreditDocument } from '@/services/invoice-credits'

export const metadata: Metadata = { title: 'Credit Note' }

export default async function CreditNotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await requirePosAccess(`/credit-notes/${encodeURIComponent(id)}`)
  const [document, { dictionary, locale }] = await Promise.all([getCreditDocument(id), getDictionary()])
  if (!document) notFound()
  const { note, original, replacement, refunds } = document
  const market = MARKET_PROFILES.SA
  const displayLocale = marketLocale(market, locale)
  const money = (amount: number) => formatMoney(amount, market, displayLocale)
  const remaining = note.refundDueMinor - refunds.reduce((sum, refund) => sum + refund.amountMinor, 0)
  const copy = dictionary.invoiceCredit
  const qrDataURL = note.qrPayload ? await QRCode.toDataURL(note.qrPayload, { errorCorrectionLevel: 'M', margin: 1, width: 220 }) : undefined

  return (
    <div className="space-y-4">
      <ActionGroups className="no-print" navigation={<>
        <Link href={`/invoices/${original.id}`} className={buttonVariants({ variant: 'outline' })}>{copy.original} · {original.invoiceNumber}</Link>
        {replacement && <Link href={`/invoices/${replacement.id}`} className={buttonVariants({ variant: 'outline' })}>{copy.replacement} · {replacement.invoiceNumber}</Link>}
      </>} actions={<PrintButton documentTitle={note.number} label={dictionary.print} />} />
      {(note.refundDueMinor > 0 || note.carriedMinor > 0) && (
        <Card className="no-print">
          <CardHeader><CardTitle>{copy.refundHistory}</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {note.carriedMinor > 0 && <p>{copy.carried} · {money(note.carriedMinor)}</p>}
            {note.refundDueMinor > 0 && <div className="flex flex-wrap items-center gap-3">
              <p>{copy.refundDue} · <strong>{money(remaining)}</strong></p>
              <RecordRefundDialog noteId={note.id} remaining={remaining} dictionary={dictionary} locale={displayLocale} />
            </div>}
            {refunds.map((refund) => (
              <p key={refund.id} className="text-muted-foreground">{formatMarketDateTime(refund.paidAt, market, displayLocale)} ·
                {' '}{refund.account === 'cash' ? dictionary.payment_cash : dictionary.payrollBank} · {money(refund.amountMinor)}</p>
            ))}
          </CardContent>
        </Card>
      )}
      <DocumentPreview label={note.number}>
        <CreditNoteDocument note={note} original={original} qrDataURL={qrDataURL} />
      </DocumentPreview>
    </div>
  )
}
