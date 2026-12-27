import type { Invoice, InvoiceCreditNote } from '@/payload-types'
import { proratedMinor, readCreditFunding } from '@/lib/invoice-credit'
import { cashAccountForPayment, type CashBalances } from '@/lib/cash'
import { invoiceCollectionAmount, moneyRelationId } from '@/lib/money-accounts'
import { documentPaymentLimit, documentPayments } from '@/lib/money-ledger'

import { creditBalances, invoiceCreditBalance } from './invoice-credit-balances'
import { cashLedgerExcludingSalesVat, type PaymentSource } from './cash-report-ledger'
import { findInvoiceReceiptPostings, totalInvoiceReceipts } from './invoice-receipt-postings'
import type { StockRequest } from './stock-ledger'

const zero: CashBalances = { cashMinor: 0, bankMinor: 0 }
const accounts = ['cashMinor', 'bankMinor'] as const

function splitAmount(amount: number, balances: CashBalances, total: number): CashBalances {
  const cashMinor = proratedMinor(amount, balances.cashMinor, total)
  return { cashMinor, bankMinor: proratedMinor(amount, balances.cashMinor + balances.bankMinor, total) - cashMinor }
}

export async function getCreditTender(invoice: Invoice, notes: InvoiceCreditNote[], req: Pick<StockRequest, 'payload'> & Partial<StockRequest>) {
  const [{ docs: [account] }, receiptsByInvoice] = await Promise.all([
    req.payload.find({
      collection: 'money-accounts', req, depth: 0, limit: 1,
      where: { invoice: { equals: invoice.id }, status: { equals: 'confirmed' } },
    }),
    findInvoiceReceiptPostings(req.payload, [invoice.id], req),
  ])
  const receipts = receiptsByInvoice.get(invoice.id) ?? []
  const deposited = totalInvoiceReceipts(receipts)
  const received = account ? (await req.payload.find({
    collection: 'money-payments', req, depth: 0, pagination: false,
    where: { account: { equals: account.id }, status: { equals: 'confirmed' } },
  })).docs : []
  const balance = invoiceCreditBalance(invoice.id, creditBalances(notes))
  const replacement = notes.find((note) => moneyRelationId(note.replacement) === invoice.id)
  const carried = replacement ? readCreditFunding(replacement) : undefined
  const vatExcluded = Boolean(invoice.vatMinor && (
    account ? account.originalAmountMinor === invoiceCollectionAmount(invoice, true) : carried?.replacementExcludedVatMinor
  ))
  const base = account?.originalAmountMinor ?? invoiceCollectionAmount(invoice, vatExcluded)
  const payments = documentPayments(received, documentPaymentLimit(base, balance))
  const paid = deposited.cashMinor + deposited.bankMinor +
    payments.reduce((sum, payment) => sum + payment.amountMinor, 0) + balance.carriedMinor
  const collectible = Math.max(0, base - balance.reductionMinor)
  const paidAvailable = Math.max(0, Math.min(collectible, paid - balance.setAsideMinor))
  const originalNotes = notes.filter((note) => moneyRelationId(note.invoice) === invoice.id)
  const vat = vatExcluded ? 0 : invoice.vatMinor - originalNotes.reduce((sum, note) => sum + note.vatMinor, 0)
  const verified = Boolean(account || receipts.length || invoice.bankPending || replacement || !invoice.totalMinor)

  const funding = { cashMinor: deposited.cashMinor + (carried?.carried.cashMinor ?? 0),
    bankMinor: deposited.bankMinor + (carried?.carried.bankMinor ?? 0) }
  const sources = new Map<string, PaymentSource>()
  const originalAmounts = new Map(received.map(({ id, amountMinor }) => [id, amountMinor]))
  for (const payment of payments) {
    const method = cashAccountForPayment(payment.paymentMethod)
    if (!method) continue
    funding[method === 'cash' ? 'cashMinor' : 'bankMinor'] += payment.amountMinor
    sources.set(`payment:${payment.id}`, { kind: 'salesReceived', invoiceId: invoice.id, collectionAmountMinor: base,
      extraMinor: originalAmounts.get(payment.id)! - payment.amountMinor })
  }
  const bookedVat: CashBalances = { ...carried?.carryVat ?? zero }
  if (receipts.length || sources.size) {
    const keys = [...sources.keys()]
    const rows = [...receipts]
    for (let offset = 0; offset < keys.length; offset += 150) {
      const { docs } = await req.payload.find({ collection: 'cash-ledger', req, depth: 0, pagination: false,
        where: { activeSource: { in: keys.slice(offset, offset + 150) } },
      })
      rows.push(...docs)
    }
    const normalized = await cashLedgerExcludingSalesVat(req.payload, rows, sources, () => null, req)
    for (const [index, row] of rows.entries()) {
      for (const method of accounts) bookedVat[method] += row[method] - normalized[index][method]
    }
  }
  for (const note of originalNotes) {
    const snapshot = readCreditFunding(note)
    for (const method of accounts) {
      funding[method] = Math.max(0, funding[method] - snapshot.setAside[method])
      bookedVat[method] += snapshot.retainedVatDelta[method]
    }
  }
  return { account, base, vatExcluded, collectible, paidAvailable, vat, funding, bookedVat, verified, payments }
}

export function allocateCreditTender(
  tender: Awaited<ReturnType<typeof getCreditTender>>, credit: { netMinor: number; vatMinor: number; totalMinor: number },
) {
  const collectionMinor = tender.vatExcluded ? credit.netMinor : credit.totalMinor
  const paidCredit = Math.max(0, collectionMinor - (tender.collectible - tender.paidAvailable))
  const setAside = splitAmount(paidCredit, tender.funding, tender.paidAvailable)
  const retainedFunds = { cashMinor: tender.funding.cashMinor - setAside.cashMinor, bankMinor: tender.funding.bankMinor - setAside.bankMinor }
  const retainedTotal = tender.paidAvailable - paidCredit
  const retainedVat = tender.vatExcluded ? 0 : proratedMinor(
    tender.vat - credit.vatMinor, retainedTotal, tender.collectible - collectionMinor,
  )
  const retainedVatByAccount = splitAmount(retainedVat, retainedFunds, retainedTotal)
  const retainedVatDelta = {
    cashMinor: retainedVatByAccount.cashMinor - tender.bookedVat.cashMinor,
    bankMinor: retainedVatByAccount.bankMinor - tender.bookedVat.bankMinor,
  }
  const heldVat = {
    cashMinor: Math.max(0, Math.min(setAside.cashMinor, -retainedVatDelta.cashMinor)),
    bankMinor: Math.max(0, Math.min(setAside.bankMinor, -retainedVatDelta.bankMinor)),
  }
  return { collectionMinor, paidCredit, setAside, heldVat, retainedVatDelta }
}

export function settleCreditFunding(credit: ReturnType<typeof allocateCreditTender>, carriedMinor: number, replacementVat: number, replacementExcludedVatMinor: number) {
  const carried = splitAmount(carriedMinor, credit.setAside, credit.paidCredit)
  const carryVat = splitAmount(replacementVat, carried, carriedMinor)
  const releasedVat = {
    cashMinor: proratedMinor(credit.heldVat.cashMinor, carried.cashMinor, credit.setAside.cashMinor),
    bankMinor: proratedMinor(credit.heldVat.bankMinor, carried.bankMinor, credit.setAside.bankMinor),
  }
  const refundVat = {
    cashMinor: credit.heldVat.cashMinor - releasedVat.cashMinor,
    bankMinor: credit.heldVat.bankMinor - releasedVat.bankMinor,
  }
  const reserveVatDelta = {
    cashMinor: credit.retainedVatDelta.cashMinor + refundVat.cashMinor + carryVat.cashMinor,
    bankMinor: credit.retainedVatDelta.bankMinor + refundVat.bankMinor + carryVat.bankMinor,
  }
  return { funding: { setAside: credit.setAside, retainedVatDelta: credit.retainedVatDelta, carried, carryVat, refundVat, replacementExcludedVatMinor },
    reserveVatDelta, carriedVatMinor: replacementVat, refundVatMinor: refundVat.cashMinor + refundVat.bankMinor }
}
