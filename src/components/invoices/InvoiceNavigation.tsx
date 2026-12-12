import { ArrowLeft, ArrowRight } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { Button, buttonVariants } from '@/components/ui/button'
import type { Dictionary } from '@/lib/localization'

function InvoiceStep({ id, search, children }: { id: string | null; search?: string; children: ReactNode }) {
  if (!id) return <Button type="button" variant="outline" disabled>{children}</Button>

  return (
    <Link href={{ pathname: `/invoices/${encodeURIComponent(id)}`, query: search ? { q: search } : undefined }}
      className={buttonVariants({ variant: 'outline' })}>
      {children}
    </Link>
  )
}

export function InvoiceNavigation({ older, newer, search, dictionary }: {
  older: string | null
  newer: string | null
  search?: string
  dictionary: Dictionary
}) {
  return (
    <nav aria-label={dictionary.invoices} className="flex flex-wrap gap-2">
      <InvoiceStep id={older} search={search}>
        <ArrowLeft aria-hidden="true" />
        {dictionary.olderInvoice}
      </InvoiceStep>
      <InvoiceStep id={newer} search={search}>
        {dictionary.newerInvoice}
        <ArrowRight aria-hidden="true" />
      </InvoiceStep>
    </nav>
  )
}
