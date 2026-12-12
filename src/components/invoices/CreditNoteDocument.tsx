import { proratedMinor } from '@/lib/invoice-credit'
import type { Invoice, InvoiceCreditNote } from '@/payload-types'

import { InvoiceBody } from './InvoiceBody'

export function CreditNoteDocument({ note, original, qrDataURL }: { note: InvoiceCreditNote; original: Invoice; qrDataURL?: string }) {
  const items = note.items.flatMap((credit) => {
    const line = original.items.find(({ id }) => id === credit.invoiceItemId)
    if (!line) return []
    const quantity = credit.quantityMilliunits || 1_000
    return [{ ...line, quantityMilliunits: quantity, priceIncludesVat: false,
      unitPriceMinor: proratedMinor(credit.netMinor, 1_000, quantity),
      netMinor: credit.netMinor, vatMinor: credit.vatMinor, totalMinor: credit.totalMinor }]
  })
  const invoice = { ...original, invoiceNumber: note.number, issuedAt: note.issuedAt,
    subtotalMinor: note.netMinor, vatMinor: note.vatMinor, totalMinor: note.totalMinor, items }
  return <InvoiceBody invoice={invoice} standard={original.invoiceType === 'standard'} qrDataURL={qrDataURL}
    credit={{ originalNumber: original.invoiceNumber, originalIssuedAt: original.issuedAt, reason: note.reason }} />
}
