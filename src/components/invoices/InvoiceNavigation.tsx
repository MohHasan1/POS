import { ArrowLeft, ArrowRight, List } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { Button, buttonVariants } from '@/components/ui/button'
import { invoiceHistoryHref, type InvoiceHistoryFilter } from '@/lib/invoice-history'
import type { Dictionary } from '@/lib/localization'

function InvoiceStep({ id, filter, children }: { id: string | null; filter: InvoiceHistoryFilter; children: ReactNode }) {
  if (!id) return <Button type="button" variant="outline" disabled>{children}</Button>

  return (
    <Link href={invoiceHistoryHref(filter, id)}
      className={buttonVariants({ variant: 'outline' })}>
      {children}
    </Link>
  )
}

export function InvoiceNavigation({ older, newer, filter, dictionary }: {
  older: string | null
  newer: string | null
  filter: InvoiceHistoryFilter
  dictionary: Dictionary
}) {
  return (
    <nav aria-label={dictionary.invoices} className="flex flex-wrap gap-2">
      <Link href={invoiceHistoryHref(filter)} className={buttonVariants({ variant: 'outline' })}>
        <List aria-hidden="true" /> {dictionary.backToInvoices}
      </Link>
      <InvoiceStep id={older} filter={filter}>
        <ArrowLeft aria-hidden="true" />
        {dictionary.olderInvoice}
      </InvoiceStep>
      <InvoiceStep id={newer} filter={filter}>
        {dictionary.newerInvoice}
        <ArrowRight aria-hidden="true" />
      </InvoiceStep>
    </nav>
  )
}
