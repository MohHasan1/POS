import type { Metadata } from 'next'
import Link from 'next/link'

import { CashSummaryDocument } from '@/components/cash/CashSummaryDocument'
import { PrintButton } from '@/components/invoices/PrintButton'
import { buttonVariants } from '@/components/ui/button'
import { cashShiftFilter } from '@/lib/cash-shifts'
import { cashReportFilter, cashReportPeriodLabels, cashShiftLabel, cashSummaryHref, cashSummaryPath } from '@/lib/cash-summary-view'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getCashClosingForReport } from '@/services/cash-closing'
import { getCashSummary } from '@/services/cash-summary'

export const metadata: Metadata = { title: 'Cash Summary PDF' }

export default async function CashSummaryPrintPage({ searchParams }: {
  searchParams: Promise<{ period?: string; start?: string; end?: string; shift?: string }>
}) {
  const params = await searchParams
  await requirePosAccess(`${cashSummaryPath}/print`, params)
  const filter = cashReportFilter(params)
  const { dictionary, locale } = await getDictionary()
  const { cash, business: report } = await getCashSummary(filter, locale, 'all', cashShiftFilter(params.shift))
  const now = new Date(report.generatedAt)
  const { shift } = cash.view
  const closing = cash.singleDay ? await getCashClosingForReport(filter, report.market, now, cash.dayClosing, cash.physicalDayClosing) : null
  const periodLabel = cashReportPeriodLabels(dictionary)[filter.period]
  const documentTitle = [report.businessName, periodLabel, cash.view.available && cashShiftLabel(shift, dictionary), dictionary.cashSummaryTitle]
    .filter(Boolean).join(' - ')

  return (
    <div className="report-print mx-auto max-w-[297mm] space-y-4">
      <div className="no-print flex flex-wrap justify-end gap-2">
        <Link className={buttonVariants({ variant: 'outline' })} href={cashSummaryHref(filter, { shift })}>
          {dictionary.cashSummaryTitle}
        </Link>
        <PrintButton documentTitle={documentTitle} label={dictionary.exportPDF} />
      </div>
      <CashSummaryDocument cash={cash} closing={closing?.closing ?? null} closingReview={closing?.needsReview}
        dictionary={dictionary} locale={locale} report={report} />
    </div>
  )
}
