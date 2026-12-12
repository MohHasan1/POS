import type { Invoice, InvoiceCreditNote } from '@/payload-types'
import { moneyRelationId } from './money-accounts'

type SaleLine = Pick<Invoice['items'][number], 'id' | 'quantityMilliunits' | 'netMinor' | 'totalMinor' | 'stock'>
type Sale = Pick<Invoice, 'id' | 'invoiceNumber' | 'issuedAt' | 'totalMinor' | 'vatMinor'> & { items: SaleLine[] }

export type CreditSale<T extends Sale> = T & { originalInvoiceId?: string }

export function salesWithCredits<T extends Sale>(invoices: T[], notes: InvoiceCreditNote[]): CreditSale<T>[] {
  const byInvoice = new Map(invoices.map((invoice) => [invoice.id, invoice]))
  const credits = notes.flatMap((note) => {
    const original = byInvoice.get(moneyRelationId(note.invoice) ?? '')
    if (!original) return []
    const items = note.items.flatMap((credit) => {
      const item = original.items.find(({ id }) => id === credit.invoiceItemId)
      if (!item) return []
      return [{
        ...item,
        id: undefined,
        quantityMilliunits: -credit.quantityMilliunits,
        netMinor: -credit.netMinor,
        vatMinor: -credit.vatMinor,
        totalMinor: -credit.totalMinor,
        stock: item.stock ? { ...item.stock,
          pieces: -(credit.quantityMilliunits * (item.stock.piecesPerUnit ?? 1) / 1_000) } : undefined,
        cost: { totalCostMinor: -(credit.directCostMinor ?? 0), unitCostMinor: 0 },
        commission: { amountMinor: -credit.commissionMinor, rateBps: 0, basisMinor: -credit.netMinor },
      }]
    })
    return [{
      ...original,
      id: note.id,
      originalInvoiceId: original.id,
      invoiceNumber: note.number,
      issuedAt: note.issuedAt,
      totalMinor: -note.totalMinor,
      vatMinor: -note.vatMinor,
      items,
    }] as CreditSale<T>[]
  })
  return [...invoices, ...credits]
}
