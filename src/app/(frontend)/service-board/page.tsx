import type { Metadata } from 'next'

import { PageHeader } from '@/components/layout/PageHeader'
import { ServiceBoardClient } from '@/components/service-board/ServiceBoardClient'
import { dateInputToISOString, todayDateInput } from '@/lib/calendar'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { employeeRelationshipId, getEmployees } from '@/services/employees'
import { getProducts } from '@/services/products'
import { getMoneyPeople } from '@/services/money'
import { getServiceBoardView } from '@/services/service-board'
import {
  areShopSettingsComplete,
  getShopSettings,
  marketContextFromSettings,
} from '@/services/settings'
import { getSalesThroughDate } from '@/services/sales-reporting'
import { getStockUnitDefinitions } from '@/services/stock-unit-definitions'
import { getProductCategories } from '@/services/product-categories'

export const metadata: Metadata = { title: 'Service Board' }

export default async function ServiceBoardPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>
}) {
  await requirePosAccess('/service-board', await searchParams)
  const [{ dictionary, locale }, employees, people, products, settings, { date }, stockUnitDefinitions, categories] = await Promise.all([
    getDictionary(),
    getEmployees(),
    getMoneyPeople(false),
    getProducts(),
    getShopSettings(),
    searchParams,
    getStockUnitDefinitions(),
    getProductCategories(),
  ])
  const market = marketContextFromSettings(settings)
  const today = todayDateInput(market.profile)
  let selectedDate = today
  if (date) {
    try {
      dateInputToISOString(date, market.profile)
      selectedDate = date
    } catch {
      selectedDate = today
    }
  }
  const selectedDateStart = new Date(dateInputToISOString(selectedDate, market.profile))
  const [view, salesThroughDate] = await Promise.all([
    getServiceBoardView(selectedDateStart),
    getSalesThroughDate(selectedDateStart),
  ])
  const configuredDefaultEmployeeId = employeeRelationshipId(settings.defaultEmployee)
  const defaultEmployeeId = employees.some(({ id }) => id === configuredDefaultEmployeeId)
    ? configuredDefaultEmployeeId
    : undefined

  return (
    <div className="space-y-5">
      <PageHeader title={dictionary.serviceBoard} description={dictionary.serviceBoardDescription} />
      <ServiceBoardClient
        allProducts={products}
        autoTranslateProducts={market.autoTranslateProducts}
        defaultEmployeeId={defaultEmployeeId}
        defaultPriceIncludesVat={settings.defaultPriceIncludesVat ?? false}
        dictionary={dictionary}
        employees={employees}
        locale={locale}
        people={people}
        selectedDate={selectedDate}
        settingsReady={areShopSettingsComplete(settings)}
        todayDate={today}
        view={view}
        salesThroughDate={salesThroughDate}
        stockUnitDefinitions={stockUnitDefinitions}
        categories={categories}
      />
    </div>
  )
}
