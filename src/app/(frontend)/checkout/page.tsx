import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getReplacementDraft } from '@/services/replacement-draft'

import { PageHeader } from '@/components/layout/PageHeader'
import { CheckoutClient } from '@/components/checkout/CheckoutClient'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getCheckoutStockCosts } from '@/services/checkout-costs'
import { employeeRelationshipId, getEmployees } from '@/services/employees'
import { getProducts } from '@/services/products'
import { getMoneyPeople } from '@/services/money'
import { areShopSettingsComplete, getShopSettings, marketContextFromSettings } from '@/services/settings'
import { getStockUnitDefinitions } from '@/services/stock-unit-definitions'
import { getProductCategories } from '@/services/product-categories'

export const metadata: Metadata = { title: 'Checkout' }

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ replace?: string }> }) {
  const params = await searchParams
  await requirePosAccess('/checkout', params)
  const [{ dictionary, locale }, employees, people, products, settings, stockUnitDefinitions, categories] = await Promise.all([
    getDictionary(),
    getEmployees(),
    getMoneyPeople(false),
    getProducts(),
    getShopSettings(),
    getStockUnitDefinitions(),
    getProductCategories(),
  ])
  const [stockCosts, replacement] = await Promise.all([
    getCheckoutStockCosts(products),
    params.replace ? getReplacementDraft(params.replace, products) : undefined,
  ])
  if (params.replace && !replacement) notFound()
  const market = marketContextFromSettings(settings)
  const configuredDefaultEmployeeId = employeeRelationshipId(settings.defaultEmployee)
  const defaultEmployeeId = employees.some(({ id }) => id === configuredDefaultEmployeeId)
    ? configuredDefaultEmployeeId
    : undefined

  return (
    <div className="space-y-5 lg:flex lg:h-[calc(100dvh-6.5rem-1px)] lg:min-h-[30rem] lg:flex-col">
      <PageHeader title={dictionary.checkout} description={dictionary.checkoutDescription} />
      <CheckoutClient
        key={replacement?.invoiceId ?? 'checkout'}
        replacement={replacement ?? undefined}
        autoTranslateProducts={market.autoTranslateProducts}
        defaultEmployeeId={defaultEmployeeId}
        defaultPriceIncludesVat={settings.defaultPriceIncludesVat ?? false}
        dictionary={dictionary}
        employees={employees}
        locale={locale}
        market={market.profile}
        people={people}
        products={products}
        secondaryLanguage={market.secondaryLanguage}
        settingsReady={areShopSettingsComplete(settings)}
        stockCosts={stockCosts}
        stockUnitDefinitions={stockUnitDefinitions}
        categories={categories}
      />
    </div>
  )
}
