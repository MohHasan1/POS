import Link from 'next/link'

import { buttonVariants } from '@/components/ui/button'
import type { Dictionary } from '@/lib/localization'

export { Pagination as StockPagination } from '@/components/ui/pagination'

export function StockNavigation({ dictionary, active }: {
  dictionary: Dictionary
  active: 'stock' | 'purchases'
}) {
  return (
    <nav aria-label={dictionary.stock.title} className="flex flex-wrap gap-2">
      <Link aria-current={active === 'stock' ? 'page' : undefined} className={buttonVariants({ variant: active === 'stock' ? 'secondary' : 'ghost' })} href="/stock">
        {dictionary.stock.onHand}
      </Link>
      <Link aria-current={active === 'purchases' ? 'page' : undefined} className={buttonVariants({ variant: active === 'purchases' ? 'secondary' : 'ghost' })} href="/stock/purchases">
        {dictionary.stock.purchases}
      </Link>
    </nav>
  )
}
