import type { Metadata } from 'next'

import { PageHeader } from '@/components/layout/PageHeader'
import { EmployeesManager } from '@/components/employees/EmployeesManager'
import { getDictionary } from '@/lib/localization'
import { requirePosAccess } from '@/lib/require-pos-access'
import { employeeRelationshipId, getEmployees } from '@/services/employees'
import { getProducts } from '@/services/products'
import { getShopSettings, marketContextFromSettings } from '@/services/settings'

export const metadata: Metadata = { title: 'Employees' }

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{ compensation?: string }>
}) {
  await requirePosAccess('/employees', await searchParams)
  const [{ dictionary }, employees, products, settings, params] = await Promise.all([
    getDictionary(),
    getEmployees(true),
    getProducts(true),
    getShopSettings(),
    searchParams,
  ])
  const market = marketContextFromSettings(settings)

  return (
    <div className="space-y-5">
      <PageHeader title={dictionary.employees} description={dictionary.employeeDescription} />
      <EmployeesManager
        key={params.compensation || 'employees'}
        defaultEmployeeId={employeeRelationshipId(settings.defaultEmployee)}
        dictionary={dictionary}
        employees={employees}
        initialCompensationEmployeeId={params.compensation}
        market={market.profile}
        products={products}
      />
    </div>
  )
}
