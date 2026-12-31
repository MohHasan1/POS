import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { CheckoutClient } from '@/components/checkout/CheckoutClient'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { marketSupports } from '@/lib/market'
import { getCheckoutStockCosts } from '@/services/checkout-costs'
import { employeeRelationshipId, getEmployees } from '@/services/employees'
import { getMoneyPeople } from '@/services/money'
import { getProducts } from '@/services/products'
import { areShopSettingsComplete, getShopSettings, marketContextFromSettings } from '@/services/settings'
import { getStockUnitDefinitions } from '@/services/stock-unit-definitions'
import { getProductCategories } from '@/services/product-categories'

export const metadata: Metadata = { title: 'Record Past Sale' }

export default async function HistoricalSalesPage() {
  await requirePosAccess('/historical-sales')
  const [{ dictionary, locale }, employees, people, products, settings, stockUnitDefinitions, categories] = await Promise.all([
    getDictionary(),
    getEmployees(),
    getMoneyPeople(false),
    getProducts(),
    getShopSettings(),
    getStockUnitDefinitions(),
    getProductCategories(),
  ])
  const market = marketContextFromSettings(settings)
  if (!marketSupports(market.profile, 'historicalSales')) notFound()
  const stockCosts = await getCheckoutStockCosts(products)
  const configuredDefaultEmployeeId = employeeRelationshipId(settings.defaultEmployee)
  const defaultEmployeeId = employees.some(({ id }) => id === configuredDefaultEmployeeId)
    ? configuredDefaultEmployeeId
    : undefined

  return (
    <div className="space-y-5 lg:flex lg:h-[calc(100dvh-6.5rem-1px)] lg:min-h-[30rem] lg:flex-col">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{dictionary.recordPastSale}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {dictionary.historicalSalesDescription}
        </p>
      </header>
      <CheckoutClient
        autoTranslateProducts={market.autoTranslateProducts}
        defaultEmployeeId={defaultEmployeeId}
        defaultPriceIncludesVat={settings.defaultPriceIncludesVat ?? false}
        dictionary={dictionary}
        employees={employees}
        locale={locale}
        market={market.profile}
        people={people}
        products={products}
        saleMode="historical"
        secondaryLanguage={market.secondaryLanguage}
        settingsReady={areShopSettingsComplete(settings)}
        stockCosts={stockCosts}
        stockUnitDefinitions={stockUnitDefinitions}
        categories={categories}
      />
    </div>
  )
}
