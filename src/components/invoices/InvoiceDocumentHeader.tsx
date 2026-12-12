import { formatMarketDate, formatMarketDateTime } from '@/lib/calendar'
import type { MarketProfile } from '@/lib/market'
import type { Invoice } from '@/payload-types'

export type InvoiceCreditHeader = { originalNumber: string; originalIssuedAt: string; reason: string }

export function InvoiceDocumentHeader({ invoice, market, standard, credit }: { invoice: Invoice; market: MarketProfile; standard: boolean; credit?: InvoiceCreditHeader }) {
  const historical = invoice.entrySource === 'paperBackfill'
  const title = credit
    ? { arabic: standard ? 'إشعار دائن ضريبي' : 'إشعار دائن ضريبي مبسط',
      english: standard ? 'Tax Credit Note' : 'Simplified Tax Credit Note' }
    : historical
    ? { arabic: 'سجل بيع سابق', english: 'Past Sale Record' }
    : standard
      ? { arabic: 'فاتورة ضريبية', english: 'Tax Invoice' }
      : { arabic: 'فاتورة ضريبية مبسطة', english: 'Simplified Tax Invoice' }

  return (
    <header className="border-b-2 border-black pb-4">
      <div className="grid grid-cols-2 items-start gap-6 text-sm font-semibold">
        <p dir="ltr">{invoice.seller.nameEnglish}</p>
        <p className="text-right" dir="rtl">{invoice.seller.nameArabic}</p>
      </div>

      <div className="mt-4 text-center">
        <h1 className="text-2xl font-bold" dir="rtl">{title.arabic}</h1>
        <p className="mt-1 text-lg font-semibold" dir="ltr">{title.english}</p>
        {historical && <p className="mt-1 text-xs">Internal record / <span dir="rtl">سجل داخلي</span></p>}
      </div>

      <dl className="mt-4 grid gap-x-8 gap-y-2 text-xs sm:grid-cols-2">
        <div>
          <dt className="font-semibold">
            <span dir="ltr">{credit ? 'Credit note number' : historical ? 'Record number' : 'Invoice number'}</span> /{' '}
            <span dir="rtl">{credit ? 'رقم الإشعار الدائن' : historical ? 'رقم السجل' : 'رقم الفاتورة'}</span>
          </dt>
          <dd className="mt-0.5 tabular-nums" dir="ltr">{invoice.invoiceNumber}</dd>
        </div>
        <div className="sm:text-right">
          <dt className="font-semibold">
            <span dir="ltr">{historical ? 'Original sale date' : 'Issue date and time'}</span> /{' '}
            <span dir="rtl">{historical ? 'تاريخ البيع الأصلي' : 'تاريخ ووقت الإصدار'}</span>
          </dt>
          <dd className="mt-0.5 tabular-nums" dir="ltr">
            {historical ? formatMarketDate(invoice.issuedAt, market, 'en-SA') : `${formatMarketDateTime(invoice.issuedAt, market, 'en-SA')} (KSA)`}
          </dd>
          <dd className="mt-0.5" dir="rtl">
            {historical ? formatMarketDate(invoice.issuedAt, market, 'ar-SA') : `${formatMarketDateTime(invoice.issuedAt, market, 'ar-SA')} (بتوقيت السعودية)`}
          </dd>
        </div>
        {credit && <>
          <div>
            <dt className="font-semibold">Original invoice / <span dir="rtl">الفاتورة الأصلية</span></dt>
            <dd>{credit.originalNumber} · {formatMarketDate(credit.originalIssuedAt, market, 'en-SA')}</dd>
          </div>
          <div>
            <dt className="font-semibold">Reason / <span dir="rtl">سبب الإصدار</span></dt>
            <dd dir="auto" className="whitespace-pre-wrap">{credit.reason}</dd>
          </div>
        </>}
        {historical && invoice.externalReference && (
          <div>
            <dt className="font-semibold">Original reference / <span dir="rtl">المرجع الأصلي</span></dt>
            <dd className="mt-0.5 break-all" dir="auto">{invoice.externalReference}</dd>
          </div>
        )}
      </dl>
    </header>
  )
}
