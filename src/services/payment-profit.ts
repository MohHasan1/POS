import type { CollectionAfterChangeHook } from 'payload'

import { moneyRelationId } from '@/lib/money-accounts'
import { allocateSupplierPayments } from '@/lib/supplier-payments'
import type { MoneyAccount, MoneyAddition, MoneyPayment } from '@/payload-types'

// An earlier payment, delivery or correction can change which part of a later
// payment settles stock. Reconcile those allocations in the originating transaction.
export const refreshPaymentProfit: CollectionAfterChangeHook<MoneyAccount | MoneyAddition | MoneyPayment> = async ({
  doc, req, context, operation,
}) => {
  if (context.refreshingProfit || ('direction' in doc && doc.direction !== 'weOwe')) return doc
  if (!('account' in doc) && operation === 'create') return doc
  const accountId = 'account' in doc ? moneyRelationId(doc.account) : doc.id
  if (!accountId) return doc
  const { payload } = req
  const { docs: payments } = await payload.find({
    collection: 'money-payments', req, depth: 0, pagination: false,
    where: { account: { equals: accountId }, status: { equals: 'confirmed' } },
  })
  if (!payments.some(({ affectsProfit }) => affectsProfit)) return doc
  const account = await payload.findByID({ collection: 'money-accounts', id: accountId, req, depth: 0 })
  if (account.kind !== 'supplierCredit') return doc
  const { docs: additions } = await payload.find({
    collection: 'money-additions', req, depth: 0, pagination: false, where: { account: { equals: accountId } },
  })
  if (!account.stockPurchase && !additions.some(({ stockPurchase }) => stockPurchase)) return doc
  const stock = new Map<string, number>()
  for (const { paymentId, amountMinor } of allocateSupplierPayments(account, additions, payments)) {
    stock.set(paymentId, (stock.get(paymentId) ?? 0) + amountMinor)
  }
  for (const payment of payments) {
    if (!payment.affectsProfit) continue
    const profitExpenseMinor = payment.amountMinor - (stock.get(payment.id) ?? 0)
    if (profitExpenseMinor === payment.profitExpenseMinor) continue
    await payload.update({
      collection: 'money-payments', req, depth: 0, id: payment.id,
      context: { refreshingProfit: true },
      data: { profitExpenseMinor, affectsProfit: profitExpenseMinor > 0 },
    })
  }
  return doc
}
