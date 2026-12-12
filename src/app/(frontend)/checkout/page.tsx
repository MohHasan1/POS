import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getReplacementDraft } from '@/services/replacement-draft'

import { CheckoutClient } from '@/components/checkout/CheckoutClient'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getCheckoutStockCosts } from '@/services/checkout-costs'
import { employeeRelationshipId, getEmployees } from '@/services/employees'
import { getProducts } from '@/services/products'
import { getProductBuyingEstimates } from '@/services/product-pricing'
import { getMoneyPeople } from '@/services/money'
import { areShopSettingsComplete, getShopSettings, marketContextFromSettings } from '@/services/settings'
import { getStockUnitDefinitions } from '@/services/stock-unit-definitions'

export const metadata: Metadata = { title: 'Checkout' }

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ replace?: string }> }) {
  const params = await searchParams
  await requirePosAccess('/checkout', params)
  const [{ dictionary, locale }, employees, people, products, settings, stockUnitDefinitions] = await Promise.all([
    getDictionary(),
    getEmployees(),
    getMoneyPeople(false),
    getProducts(),
    getShopSettings(),
    getStockUnitDefinitions(),
  ])
  const [stockCosts, buyingEstimates, replacement] = await Promise.all([
    getCheckoutStockCosts(products),
    getProductBuyingEstimates(products),
    params.replace ? getReplacementDraft(params.replace, products) : undefined,
  ])
  if (params.replace && !replacement) notFound()
  const market = marketContextFromSettings(settings)
  const configuredDefaultEmployeeId = employeeRelationshipId(settings.defaultEmployee)
  const defaultEmployeeId = employees.some(({ id }) => id === configuredDefaultEmployeeId)
    ? configuredDefaultEmployeeId
    : undefined

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{dictionary.checkout}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{dictionary.checkoutDescription}</p>
      </header>
      <CheckoutClient
        key={replacement?.invoiceId ?? 'checkout'}
        replacement={replacement ?? undefined}
        autoTranslateProducts={market.autoTranslateProducts}
        buyingEstimates={buyingEstimates}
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
      />
    </div>
  )
}
