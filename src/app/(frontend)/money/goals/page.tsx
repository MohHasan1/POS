import type { Metadata } from 'next'

import { SavingsGoalsClient } from '@/components/savings-goals/SavingsGoalsClient'
import { getDictionary } from '@/lib/localization'
import { marketLocale } from '@/lib/market'
import { requirePosAccess } from '@/lib/require-pos-access'
import { getSavingsDashboard } from '@/services/savings-goals'
import { getMarketContext } from '@/services/settings'

export const metadata: Metadata = { title: 'Savings Goals' }

export default async function SavingsGoalsPage() {
  await requirePosAccess('/money/goals')
  const [{ dictionary, locale }, market] = await Promise.all([getDictionary(), getMarketContext()])
  if (!market.configured) return <p role="status">{dictionary.savingsGoals.errors.setupRequired}</p>
  const dashboard = await getSavingsDashboard()
  return <SavingsGoalsClient dashboard={dashboard} dictionary={dictionary} locale={marketLocale(dashboard.market, locale)} />
}
