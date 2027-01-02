import type { MoneyAccount, MoneyAddition, MoneyPayment } from '@/payload-types'

import { moneyRelationId } from './money-accounts'

export type SupplierPayment = Pick<MoneyPayment, 'id' | 'stockPurchase' | 'status' | 'amountMinor' | 'paymentDate' | 'createdAt'>
export type SupplierAddition = Pick<MoneyAddition, 'id' | 'stockPurchase' | 'status' | 'amountMinor' | 'entryDate' | 'createdAt'>

type SupplierEntry = {
  purchaseId?: string
  date: string
  remaining: number
}

export type SupplierAllocation = { purchaseId: string; paymentId: string; amountMinor: number }

// A payment made while purchasing belongs to that delivery. Other payments
// settle the oldest outstanding entries, including manual amounts.
export function allocateSupplierPayments(account: MoneyAccount, additions: SupplierAddition[], payments: SupplierPayment[]) {
  const entries: SupplierEntry[] = [{
    purchaseId: moneyRelationId(account.stockPurchase),
    date: account.recordDate,
    remaining: account.originalAmountMinor,
  }]
  const order = (a: { createdAt: string; id: string }, b: { createdAt: string; id: string }) =>
    a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  for (const entry of additions.filter(({ status }) => status === 'confirmed')
    .sort((a, b) => a.entryDate.localeCompare(b.entryDate) || order(a, b))) {
    entries.push({ purchaseId: moneyRelationId(entry.stockPurchase), date: entry.entryDate, remaining: entry.amountMinor })
  }
  const allocated: SupplierAllocation[] = []
  const paid = payments.filter(({ status }) => status === 'confirmed')
    .sort((a, b) => a.paymentDate.localeCompare(b.paymentDate) || order(a, b))
  function apply(entry: SupplierEntry, paymentId: string, amount: number) {
    const used = Math.min(amount, entry.remaining)
    if (entry.purchaseId && used) allocated.push({ purchaseId: entry.purchaseId, paymentId, amountMinor: used })
    entry.remaining -= used
    return amount - used
  }
  for (const payment of paid) {
    const target = moneyRelationId(payment.stockPurchase)
    if (!target) continue
    const entry = entries.find(({ purchaseId }) => purchaseId === target)
    if (!entry || entry.date > payment.paymentDate || apply(entry, payment.id, payment.amountMinor)) {
      throw new Error('Correct the payment for this purchase before changing its total.')
    }
  }
  let next = 0
  for (const payment of paid) {
    if (payment.stockPurchase) continue
    let remaining = payment.amountMinor
    while (remaining && next < entries.length && entries[next].date <= payment.paymentDate) {
      remaining = apply(entries[next], payment.id, remaining)
      if (!entries[next].remaining) next++
    }
    if (remaining) throw new Error('Correct the record payments before reducing this amount.')
  }
  return allocated
}
