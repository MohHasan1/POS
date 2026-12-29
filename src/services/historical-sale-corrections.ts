import { invoiceReceiptSource } from './invoice-receipt-postings'
import { withStockTransaction, type StockRequest } from './stock-ledger'
import { maxInvoiceNumberLength, type SaleNumberChange } from '@/lib/invoice-number'

export async function getCorrectableSale(req: StockRequest, id: string) {
  const invoice = await req.payload.findByID({
    collection: 'invoices', id, req, depth: 0, disableErrors: true,
  })
  if (invoice?.entrySource === 'paperBackfill' && invoice.invoiceType === 'sales' && !invoice.qrPayload) {
    return invoice
  }
}

export function correctHistoricalSaleNumber(input: SaleNumberChange) {
  return withStockTransaction(async (req) => {
    const { payload } = req
    const invoice = await getCorrectableSale(req, input.invoiceId)
    if (!invoice) return 'notHistorical' as const
    if (invoice.invoiceNumber !== input.originalNumber) return 'changed' as const

    const number = input.invoiceNumber.trim()
    if (!number || number.length > maxInvoiceNumberLength || /[\r\n\t]/.test(number)) return 'invalidNumber' as const
    if (number === invoice.invoiceNumber) return 'sameNumber' as const
    const previous = invoice.previousNumbers ?? []
    const restoring = previous.some((entry) => entry.number === number)
    const { totalDocs } = await payload.count({
      collection: 'invoices', req,
      where: {
        id: { not_equals: invoice.id },
        or: [{ invoiceNumber: { equals: number } }, { 'previousNumbers.number': { equals: number } }],
      },
    })
    if (totalDocs) return 'duplicate' as const
    if (!restoring && /^(INV|CN)-/i.test(number)) return 'reserved' as const

    await payload.update({
      collection: 'invoices', id: invoice.id, req, depth: 0, overrideAccess: true,
      data: {
        invoiceNumber: number,
        previousNumbers: [...previous.filter((entry) => entry.number !== number), { number: invoice.invoiceNumber }],
      },
    })
    // Direct receipts store the invoice number as their display label.
    await payload.update({
      collection: 'cash-ledger', req, depth: 0, data: { note: number },
      where: { source: { equals: invoiceReceiptSource(invoice.id) }, note: { equals: invoice.invoiceNumber } },
    })
  })
}
