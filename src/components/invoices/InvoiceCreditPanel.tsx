'use client'

import Link from 'next/link'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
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
    <Card className="no-print space-y-3 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{copy.titlePlural}</h2>
        {creditable && <Button variant="outline" size="sm" onClick={() => setOpen(true)}>{copy.returnOrCorrect}</Button>}
      </div>
      {credit.replaces && (
        <p className="flex flex-wrap items-baseline gap-2 text-sm">
          <span className="text-muted-foreground">{copy.original}</span>
          <Link className="font-medium text-primary underline underline-offset-4" href={`/credit-notes/${credit.replaces.id}`}>{credit.replaces.number}</Link>
        </p>
      )}
      {credit.notes.length > 0 && (
        <ul className="divide-y text-sm">
          {credit.notes.map((note) => {
            const due = note.refundDueMinor - credit.refunds.reduce((sum, refund) => refund.note === note.id ? sum + refund.amountMinor : sum, 0)
            return <li key={note.id} className="grid gap-1 py-2 first:pt-0 last:pb-0 sm:grid-cols-3 sm:items-center">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <Link className="font-medium text-primary underline underline-offset-4" href={`/credit-notes/${note.id}`}>{note.number}</Link>
                <span className="text-muted-foreground">{copy[note.kind]}</span>
              </div>
              <p className="tabular-nums"><span className="text-muted-foreground">{dictionary.total}</span> {money(note.totalMinor)}</p>
              {due > 0 && <p className="font-medium tabular-nums sm:text-right">{copy.refundDue} {money(due)}</p>}
            </li>
          })}
        </ul>
      )}
      {!creditable && <p className="text-sm text-muted-foreground">{copy.noCredit}</p>}
      {open && <InvoiceCreditDialog invoice={invoice} credit={credit} dictionary={dictionary} locale={locale} onClose={() => setOpen(false)} />}
    </Card>
  )
}
