import { distributeRegister } from '@/lib/payment-funding'
import { randomUUID } from 'node:crypto'

import { moneyRelationId } from '@/lib/money-accounts'
import type { SplitPaymentInput } from '@/lib/money-types'
import type { MoneyPayment } from '@/payload-types'

import { cashTransaction } from './cash-report'
import { createMoneyPaymentInTransaction } from './money'

export async function createSplitPayment(input: SplitPaymentInput) {
  const { allocations, personId, direction, idempotencyKey, expectedEligibleMinor, ...details } = input
  const ids = allocations.map(({ accountId }) => accountId)
  if (ids.length < 2 || new Set(ids).size !== ids.length) throw new Error('Choose at least two different records.')
  const total = allocations.reduce((sum, row) => sum + row.amountMinor, 0)
  if (!Number.isSafeInteger(total) || total !== input.amountMinor) throw new Error('The amounts must match the payment total.')
  const shares = details.registerMinor == null ? undefined :
    distributeRegister(allocations.map(({ amountMinor }) => amountMinor), details.registerMinor)
  return cashTransaction(async (req) => {
    const { payload } = req
    const { docs: previous } = await payload.find({
      collection: 'money-payments', req, depth: 0, pagination: false,
      where: { paymentGroupId: { equals: idempotencyKey } },
    })
    if (previous.length) {
      if (previous.length !== ids.length || previous.some((item) =>
        item.direction !== direction || (details.affectsProfit === false && item.affectsProfit) ||
        Boolean(item.excludeFromCash) !== (details.countInMoneyOut === false) || !allocations.some((row) =>
          row.accountId === moneyRelationId(item.account) && row.amountMinor === item.amountMinor &&
          (shares == null || shares[allocations.indexOf(row)] === item.registerMinor)))) {
        throw new Error('This payment was already saved with different amounts.')
      }
      if (details.affectsProfit && !previous.some((item) => item.affectsProfit)) {
        throw new Error('This payment was already saved with a different profit choice.')
      }
      return previous
    }
    const payments: MoneyPayment[] = []
    for (const [index, allocation] of allocations.entries()) {
      const record = await payload.findByID({ collection: 'money-accounts', id: allocation.accountId, req, depth: 0 })
      if (record.direction !== direction || moneyRelationId(record.person) !== personId) {
        throw new Error('Choose records for the same person and direction.')
      }
      const payment = await createMoneyPaymentInTransaction({
        ...details, ...allocation, registerMinor: shares?.[index], idempotencyKey: index === 0 ? idempotencyKey : randomUUID(),
      }, req, undefined, idempotencyKey)
      if (payment.paymentGroupId !== idempotencyKey) throw new Error('This payment key is already in use.')
      payments.push(payment)
    }
    const eligible = payments.reduce((total, payment) => total + (payment.profitExpenseMinor ?? 0), 0)
    if (input.affectsProfit && (!eligible || (expectedEligibleMinor != null && eligible !== expectedEligibleMinor))) {
      throw new Error('The eligible expense changed. Refresh and review the split payment.')
    }
    return payments
  })
}
