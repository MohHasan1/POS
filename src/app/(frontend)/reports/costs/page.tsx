import type { Metadata } from 'next'

import { PageHeader } from '@/components/layout/PageHeader'
import { MissingCostsClient } from '@/components/reports/MissingCostsClient'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getMissingCostLines } from '@/services/business-reporting'
import { getShopSettings, marketContextFromSettings } from '@/services/settings'

export const metadata: Metadata = { title: 'Missing costs' }

export default async function MissingCostsPage() {
  await requirePosAccess('/reports/costs')
  const [{ dictionary, locale }, lines, settings] = await Promise.all([
    getDictionary(),
    getMissingCostLines(),
    getShopSettings(),
  ])
  const market = marketContextFromSettings(settings).profile

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader title={dictionary.missingCosts} description={dictionary.missingCostsDescription} />
      <MissingCostsClient dictionary={dictionary} lines={lines} locale={locale} market={market} />
    </div>
  )
}
