import type { Metadata } from 'next'

import { PageHeader } from '@/components/layout/PageHeader'
import { BusinessInformationForm } from '@/components/business/BusinessInformationForm'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getShopSettings, isCountryLocked } from '@/services/settings'

export const metadata: Metadata = { title: 'Business Information' }

export default async function BusinessPage() {
  await requirePosAccess('/business')
  const [{ dictionary }, settings, countryLocked] = await Promise.all([
    getDictionary(),
    getShopSettings(),
    isCountryLocked(),
  ])

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title={dictionary.businessInformation} description={dictionary.businessDescription} />
      <BusinessInformationForm dictionary={dictionary} settings={settings} countryLocked={countryLocked} />
    </div>
  )
}
