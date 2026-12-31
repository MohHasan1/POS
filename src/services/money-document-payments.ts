import type { Payload, PayloadRequest } from 'payload'

import { moneyRelationId } from '@/lib/money-accounts'
import { documentPaymentLimit, documentPayments } from '@/lib/money-ledger'
import { allocateSupplierPayments, type SupplierAllocation } from '@/lib/supplier-payments'
import type { MoneyAccount } from '@/payload-types'

import { creditBalances, findCreditsForInvoices } from './invoice-credit-balances'

// A report may include only part of a record's payment history. Allocate against the whole
// history for records with additions, then return the extra portion of each payment.
export async function getDocumentPaymentAmounts(
  payload: Payload, accounts: MoneyAccount[], req?: Partial<PayloadRequest>,
) {
  const extra = new Map<string, number>()
  const stock: SupplierAllocation[] = []
  const linked = new Map(accounts.filter(({ invoice, kind }) => invoice || kind === 'supplierCredit')
    .map((account) => [account.id, account]))
  const ids = [...linked.keys()]
  for (let i = 0; i < ids.length; i += 150) {
    const { docs: additions } = await payload.find({
      collection: 'money-additions', depth: 0, pagination: false, req,
      where: { account: { in: ids.slice(i, i + 150) }, status: { equals: 'confirmed' } },
    })
    const affected = ids.slice(i, i + 150).filter((id) => linked.get(id)?.stockPurchase ||
      additions.some((entry) => moneyRelationId(entry.account) === id && (entry.stockPurchase || linked.get(id)?.invoice)))
    if (!affected.length) continue
    const invoiceIds = affected.flatMap((id) => moneyRelationId(linked.get(id)?.invoice) ?? [])
    const [{ docs: payments }, notes] = await Promise.all([
      payload.find({
        collection: 'money-payments', depth: 0, pagination: false, req,
        where: { account: { in: affected }, status: { equals: 'confirmed' } },
      }),
      findCreditsForInvoices(payload, invoiceIds, req),
    ])
    const balances = creditBalances(notes)
    const grouped = new Map<string, typeof payments>()
    for (const payment of payments) {
      const id = moneyRelationId(payment.account)!
      if (!grouped.has(id)) grouped.set(id, [])
      grouped.get(id)!.push(payment)
    }
    for (const [id, entries] of grouped) {
      const account = linked.get(id)!
      if (account.kind === 'supplierCredit') {
        const allocations = allocateSupplierPayments(account, additions.filter(({ account }) => moneyRelationId(account) === id), entries)
        stock.push(...allocations)
        const applied = new Map<string, number>()
        for (const part of allocations) applied.set(part.paymentId, (applied.get(part.paymentId) ?? 0) + part.amountMinor)
        for (const payment of entries) {
          const excess = payment.amountMinor - (applied.get(payment.id) ?? 0)
          if (excess) extra.set(payment.id, excess)
        }
        continue
      }
      const limit = documentPaymentLimit(account.originalAmountMinor, balances.get(moneyRelationId(account.invoice) ?? ''))
      const applied = new Map(documentPayments(entries, limit).map(({ id, amountMinor }) => [id, amountMinor]))
      for (const payment of entries) {
        const excess = payment.amountMinor - (applied.get(payment.id) ?? 0)
        if (excess) extra.set(payment.id, excess)
      }
    }
  }
  return { extra, stock }
}
