import { SectionNavigation } from '@/components/ui/section-navigation'
import type { Dictionary } from '@/lib/localization'

export function ExpensesNavigation({ active, dictionary }: { active: 'expenses' | 'stock'; dictionary: Dictionary }) {
  return (
    <SectionNavigation label={dictionary.expenses} activeHref={active === 'expenses' ? '/expenses' : '/expenses/stock-purchases'}
      items={[
        { href: '/expenses', label: dictionary.expenses },
        { href: '/expenses/stock-purchases', label: dictionary.stock.expensePurchases },
      ]} />
  )
}
