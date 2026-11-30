import Link from 'next/link'

import { buttonVariants } from '@/components/ui/button'
import type { Dictionary } from '@/lib/localization'

export function ExpensesNavigation({ active, dictionary }: { active: 'expenses' | 'stock'; dictionary: Dictionary }) {
  return (
    <nav aria-label={dictionary.expenses} className="flex flex-wrap gap-2">
      <Link aria-current={active === 'expenses' ? 'page' : undefined} href="/expenses"
        className={buttonVariants({ variant: active === 'expenses' ? 'secondary' : 'ghost' })}>{dictionary.expenses}</Link>
      <Link aria-current={active === 'stock' ? 'page' : undefined} href="/expenses/stock-purchases"
        className={buttonVariants({ variant: active === 'stock' ? 'secondary' : 'ghost' })}>{dictionary.stock.expensePurchases}</Link>
    </nav>
  )
}
