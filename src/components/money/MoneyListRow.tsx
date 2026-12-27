import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { TableCell, TableRow } from '@/components/ui/table'

export function MoneyListRow({ number, href, title, detail, children }: {
  number: number
  href: string
  title: string
  detail?: string | null
  children: ReactNode
}) {
  return (
    <TableRow className="relative cursor-pointer max-md:grid max-md:grid-cols-3 max-md:px-3 max-md:py-2">
      <TableCell className="w-12 pl-4 tabular-nums text-muted-foreground max-md:col-start-1 max-md:row-start-1 max-md:w-auto max-md:pl-2">
        {number}
      </TableCell>
      <TableCell className="whitespace-normal md:max-w-72 md:py-3 max-md:col-span-2 max-md:row-start-1">
        <Link href={href} className="flex items-center gap-2 text-primary outline-none underline-offset-4 hover:underline
          after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring">
          <span className="min-w-0">
            <span className="block font-medium whitespace-pre-line wrap-anywhere">{title}</span>
            {detail && <span className="mt-0.5 block text-xs text-muted-foreground">{detail}</span>}
          </span>
          <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
        </Link>
      </TableCell>
      {children}
    </TableRow>
  )
}
