import type { Metadata } from 'next'

import { InventoryReportDocument } from '@/components/products/InventoryReportDocument'
import { ReportPrintPreview } from '@/components/reports/ReportPrintPreview'
import { toMarketDateInput } from '@/lib/calendar'
import { inventoryHref, inventoryQuery } from '@/lib/inventory-stats'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getInventoryReport } from '@/services/inventory-stats'

export const metadata: Metadata = { title: 'Inventory Stats PDF' }

export default async function InventoryPrintPage({ searchParams }: {
  searchParams: Promise<Parameters<typeof inventoryQuery>[0]>
}) {
  const params = await searchParams
  await requirePosAccess('/products/stats/print', params)
  const filter = inventoryQuery(params)
  const [{ dictionary, locale }, report] = await Promise.all([getDictionary(), getInventoryReport(filter)])
  const title = dictionary.inventoryStats.title
  return (
    <ReportPrintPreview dictionary={dictionary} backHref={inventoryHref(filter)} backLabel={dictionary.inventoryStats.backToStats}
      documentTitle={`${report.businessName} - ${title} - ${toMarketDateInput(report.generatedAt, report.market)}`}>
      <InventoryReportDocument report={report} dictionary={dictionary} locale={locale} />
    </ReportPrintPreview>
  )
}
