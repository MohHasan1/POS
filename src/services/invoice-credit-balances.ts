import type { Payload, PayloadRequest, Where } from 'payload'

import { readCreditFunding } from '@/lib/invoice-credit'
import { moneyRelationId } from '@/lib/money-accounts'
import type { InvoiceCreditNote } from '@/payload-types'

export async function findInvoiceCredits(payload: Payload, where?: Where, req?: Partial<PayloadRequest>) {
  return (await payload.find({
    collection: 'invoice-credit-notes', req, depth: 0, pagination: false,
    sort: ['issuedAt', 'id'], where,
  })).docs
}

export async function findCreditsForInvoices(payload: Payload, invoiceIds: string[], req?: Partial<PayloadRequest>) {
  const ids = [...new Set(invoiceIds)]
  const notes = new Map<string, InvoiceCreditNote>()
  for (let offset = 0; offset < ids.length; offset += 150) {
    const batch = ids.slice(offset, offset + 150)
    const batchNotes = await findInvoiceCredits(payload, {
      or: [{ invoice: { in: batch } }, { replacement: { in: batch } }],
    }, req)
    for (const note of batchNotes) notes.set(note.id, note)
  }
  return [...notes.values()]
}

type CreditBalance = { reductionMinor: number; carriedMinor: number; setAsideMinor: number; excludedVatMinor: number }

export function applyCreditNote(balances: Map<string, CreditBalance>, note: InvoiceCreditNote) {
  const originalId = moneyRelationId(note.invoice)
  if (originalId) {
    const balance = invoiceCreditBalance(originalId, balances)
    balance.reductionMinor += note.collectionMinor
    balance.setAsideMinor += note.refundDueMinor + note.carriedMinor
    balances.set(originalId, balance)
  }
  const replacementId = moneyRelationId(note.replacement)
  if (replacementId) {
    const replacement = invoiceCreditBalance(replacementId, balances)
    replacement.carriedMinor += note.carriedMinor
    replacement.excludedVatMinor = readCreditFunding(note).replacementExcludedVatMinor
    balances.set(replacementId, replacement)
  }
}

export function creditBalances(notes: InvoiceCreditNote[]) {
  const balances = new Map<string, CreditBalance>()
  for (const note of notes) applyCreditNote(balances, note)
  return balances
}

export function invoiceCreditBalance(invoiceId: string | undefined, balances: Map<string, CreditBalance>) {
  return (invoiceId && balances.get(invoiceId)) || { reductionMinor: 0, carriedMinor: 0, setAsideMinor: 0, excludedVatMinor: 0 }
}

export async function ensureCreditPaymentEditable(invoiceId: string, req?: Partial<PayloadRequest>, payload = req?.payload) {
  if (payload && (await findCreditsForInvoices(payload, [invoiceId], req)).length) {
    throw new Error('This payment is linked to a credit note. Record a refund from the credit note.')
  }
}

export async function getRefundsForNotes(payload: Payload, ids: string[], req?: Partial<PayloadRequest>) {
  const refunds = []
  for (let offset = 0; offset < ids.length; offset += 150) {
    const { docs } = await payload.find({
      collection: 'invoice-refunds', req, depth: 0, pagination: false,
      where: { note: { in: ids.slice(offset, offset + 150) } }, sort: ['paidAt', 'id'],
    })
    refunds.push(...docs)
  }
  return refunds
}

export async function getCreditOriginals(payload: Payload, notes: InvoiceCreditNote[]) {
  const ids = [...new Set(notes.flatMap(({ invoice }) => moneyRelationId(invoice) ?? []))]
  const originals = []
  for (let offset = 0; offset < ids.length; offset += 150) {
    const { docs } = await payload.find({
      collection: 'invoices', depth: 0, pagination: false, where: { id: { in: ids.slice(offset, offset + 150) } },
    })
    originals.push(...docs)
  }
  return originals
}
