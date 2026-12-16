import type { Metadata } from 'next'

import { PageHeader } from '@/components/layout/PageHeader'
import { ApplicationPreferences } from '@/components/settings/ApplicationPreferences'
import { InvoicingPreferences } from '@/components/settings/InvoicingPreferences'
import { OfflineTranslationSettings } from '@/components/settings/OfflineTranslationSettings'
import { MarketProfileSummary } from '@/components/settings/MarketProfileSummary'
import { ProductLanguagePreferences } from '@/components/settings/ProductLanguagePreferences'
import { PosAccessSettings } from '@/components/settings/PosAccessSettings'
import { SettingsSection } from '@/components/ui/settings-section'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getShopSettings, isCountryLocked, marketContextFromSettings } from '@/services/settings'

export const metadata: Metadata = { title: 'Settings' }

export default async function SettingsPage() {
  const access = await requirePosAccess('/settings')
  const [{ dictionary, locale }, settings, locked] = await Promise.all([
    getDictionary(),
    getShopSettings(),
    isCountryLocked(),
  ])
  const market = marketContextFromSettings(settings)

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title={dictionary.settings} description={dictionary.settingsDescription} />
      <SettingsSection title={dictionary.posAccess.adminAccess} defaultOpen>
        <PosAccessSettings dictionary={dictionary} initialAccess={access} />
      </SettingsSection>
      <SettingsSection title={dictionary.interfacePreferences}>
        <ApplicationPreferences dictionary={dictionary} locale={locale} />
      </SettingsSection>
      <SettingsSection title={dictionary.posAccess.businessProfile}>
        <MarketProfileSummary dictionary={dictionary} locked={locked} profile={market.profile} />
      </SettingsSection>
      <SettingsSection title={dictionary.posAccess.productLanguages}>
        <ProductLanguagePreferences
          autoTranslateProducts={market.autoTranslateProducts}
          dictionary={dictionary}
          secondaryLanguage={market.secondaryLanguage}
        />
        {market.autoTranslateProducts && (
          <OfflineTranslationSettings dictionary={dictionary} targetLanguage={market.secondaryLanguage} />
        )}
      </SettingsSection>
      {market.profile.taxMode === 'saudiVat' && (
        <SettingsSection title={dictionary.posAccess.invoicing}>
          <InvoicingPreferences
            defaultPriceIncludesVat={settings.defaultPriceIncludesVat ?? false}
            dictionary={dictionary}
          />
        </SettingsSection>
      )}
    </div>
  )
}
