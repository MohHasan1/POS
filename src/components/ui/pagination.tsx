import Link from 'next/link'

import type { Dictionary, Locale } from '@/lib/localization'
import { Button, buttonVariants } from './button'

export function Pagination({ dictionary, page, total, href, locale = 'en' }: {
  dictionary: Dictionary
  page: number
  total: number
  href: (page: number) => string
  locale?: Locale
}) {
  if (total <= 1 && page <= 1) return null
  const number = new Intl.NumberFormat(locale, { useGrouping: false })
  const label = dictionary.pageOf.replace('{page}', number.format(page)).replace('{total}', number.format(Math.max(1, total)))
  const style = buttonVariants({ variant: 'outline', size: 'sm' })
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-end gap-2">
      <span className="text-sm text-muted-foreground">{label}</span>
      {page > 1
        ? <Link href={href(page - 1)} className={style}>{dictionary.previous}</Link>
        : <Button size="sm" variant="outline" disabled>{dictionary.previous}</Button>}
      {page < total
        ? <Link href={href(page + 1)} className={style}>{dictionary.next}</Link>
        : <Button size="sm" variant="outline" disabled>{dictionary.next}</Button>}
    </nav>
  )
}
