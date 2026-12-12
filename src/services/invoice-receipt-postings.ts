import type { Payload, PayloadRequest } from 'payload'

import type { CashBalances } from '@/lib/cash'
import type { CashLedger } from '@/payload-types'

export const invoiceReceiptSource = (invoiceId: string) => `sale:${invoiceId}`

export async function findInvoiceReceiptPostings(payload: Payload, invoiceIds: string[], req?: Partial<PayloadRequest>) {
  const byInvoice = new Map<string, CashLedger[]>()
  for (let offset = 0; offset < invoiceIds.length; offset += 150) {
    const { docs } = await payload.find({
      collection: 'cash-ledger', depth: 0, pagination: false, req,
      sort: ['effectiveAt', 'createdAt', 'id'],
      where: {
        source: { in: invoiceIds.slice(offset, offset + 150).map(invoiceReceiptSource) },
        activeSource: { exists: true },
        kind: { equals: 'sale' },
      },
    })
    for (const posting of docs) {
      const invoiceId = posting.source?.slice('sale:'.length)
      if (!invoiceId) continue
      const postings = byInvoice.get(invoiceId) ?? []
      postings.push(posting)
      byInvoice.set(invoiceId, postings)
    }
  }
  return byInvoice
}

export function totalInvoiceReceipts(postings: CashLedger[]): CashBalances {
  return postings.reduce((total, posting) => ({
    cashMinor: total.cashMinor + posting.cashMinor,
    bankMinor: total.bankMinor + posting.bankMinor,
  }), { cashMinor: 0, bankMinor: 0 })
}
