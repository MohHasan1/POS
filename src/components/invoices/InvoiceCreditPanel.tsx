'use client'

import Link from 'next/link'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import type { Dictionary } from '@/lib/localization'
import { MARKET_PROFILES } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { Invoice } from '@/payload-types'
import type { InvoiceCreditContext } from '@/services/invoice-credits'

import { InvoiceCreditDialog } from './InvoiceCreditDialog'

export function InvoiceCreditPanel({ invoice, credit, dictionary, locale }: {
  invoice: Pick<Invoice, 'id' | 'invoiceNumber' | 'items'>
  credit: InvoiceCreditContext
  dictionary: Dictionary
  locale: string
}) {
  const [open, setOpen] = useState(false)
  const copy = dictionary.invoiceCredit
  const money = (amount: number) => formatMoney(amount, MARKET_PROFILES.SA, locale)
  const creditable = credit.available.some(({ remaining }) => remaining.net > 0 || remaining.vat > 0)
  return (
    <section className="no-print space-y-3 rounded-lg bg-muted/50 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{copy.titlePlural}</h2>
        {creditable && <Button variant="outline" onClick={() => setOpen(true)}>{copy.returnOrCorrect}</Button>}
      </div>
      {credit.replaces && (
        <p className="text-sm">{copy.original} · <Link className="underline underline-offset-4" href={`/credit-notes/${credit.replaces.id}`}>{credit.replaces.number}</Link></p>
      )}
      {credit.notes.length > 0 && (
        <ul className="space-y-1.5 text-sm">
          {credit.notes.map((note) => {
            const due = note.refundDueMinor - credit.refunds.reduce((sum, refund) => refund.note === note.id ? sum + refund.amountMinor : sum, 0)
            return <li key={note.id} className="flex flex-wrap gap-x-3">
              <Link className="font-medium text-primary underline underline-offset-4" href={`/credit-notes/${note.id}`}>{note.number}</Link>
              <span>{money(note.totalMinor)}</span>
              {due > 0 && <span className="text-muted-foreground">{copy.refundDue} · {money(due)}</span>}
            </li>
          })}
        </ul>
      )}
      {!creditable && <p className="text-sm text-muted-foreground">{copy.noCredit}</p>}
      {open && <InvoiceCreditDialog invoice={invoice} credit={credit} dictionary={dictionary} locale={locale} onClose={() => setOpen(false)} />}
    </section>
  )
}
