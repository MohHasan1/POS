import { ArrowDown } from 'lucide-react'
import Link from 'next/link'

import { buttonVariants } from '@/components/ui/button'
import { TableHead } from '@/components/ui/table'
import { invoiceHistoryHref, type InvoiceHistoryFilter, type InvoiceHistorySort } from '@/lib/invoice-history'

export function InvoiceSortHeader({ filter, sort, label }: {
  filter: InvoiceHistoryFilter
  sort: InvoiceHistorySort
  label: string
}) {
  const active = filter.sort === sort
  return (
    <TableHead aria-sort={active ? 'descending' : 'none'}>
      {active ? (
        <span className="inline-flex items-center gap-1">
          {label} <ArrowDown className="size-4" aria-hidden="true" />
        </span>
      ) : (
        <Link href={invoiceHistoryHref({ ...filter, sort, page: 1 })}
          className={buttonVariants({ variant: 'ghost', size: 'sm', className: '-ml-2 text-sm underline underline-offset-4' })}>
          {label}
        </Link>
      )}
    </TableHead>
  )
}
