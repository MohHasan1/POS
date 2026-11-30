import Link from 'next/link'

import { buttonVariants } from '@/components/ui/button'
import type { Dictionary } from '@/lib/localization'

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

export function StockPagination({ dictionary, page, total, href }: {
  dictionary: Dictionary
  page: number
  total: number
  href: (page: number) => string
}) {
  if (total <= 1 && page <= 1) return null
  const style = buttonVariants({ variant: 'outline', size: 'sm' })
  return (
    <nav aria-label={dictionary.pageOf.replace('{page}', String(page)).replace('{total}', String(total))} className="flex items-center justify-end gap-2">
      <span className="text-sm text-muted-foreground">{dictionary.pageOf.replace('{page}', String(page)).replace('{total}', String(Math.max(1, total)))}</span>
      {page > 1 && <Link href={href(page - 1)} className={style}>{dictionary.previous}</Link>}
      {page < total && <Link href={href(page + 1)} className={style}>{dictionary.next}</Link>}
    </nav>
  )
}
