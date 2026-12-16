import type { Metadata } from 'next'

import { PageHeader } from '@/components/layout/PageHeader'
import { StockUnitCatalog } from '@/components/stock/StockUnitCatalog'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getStockUnitDefinitions } from '@/services/stock-unit-definitions'

export const metadata: Metadata = { title: 'Units' }

export default async function UnitsPage() {
  await requirePosAccess('/stock/units')
  const [{ dictionary, locale }, units] = await Promise.all([getDictionary(), getStockUnitDefinitions(true)])

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title={dictionary.stock.unitCatalog} description={dictionary.stock.unitCatalogDescription} />
      <StockUnitCatalog dictionary={dictionary} locale={locale} units={units} />
    </div>
  )
}
