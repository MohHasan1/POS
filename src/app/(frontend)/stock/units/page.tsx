import type { Metadata } from 'next'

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
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{dictionary.stock.unitCatalog}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{dictionary.stock.unitCatalogDescription}</p>
      </header>
      <StockUnitCatalog dictionary={dictionary} locale={locale} units={units} />
    </div>
  )
}
