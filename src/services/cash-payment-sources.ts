import type { CashLedger } from '@/payload-types'

import type { CashRequest } from './cash-postings'
import type { PaymentSource } from './cash-report-ledger'

export async function getPaymentSources(payload: CashRequest['payload'], rows: CashLedger[], req?: CashRequest) {
  const keys = [...new Set(rows.flatMap(({ source }) =>
    source?.startsWith('payment:') ? [source.slice('payment:'.length)] : []))]
  const sources = new Map<string, PaymentSource>()
  for (let i = 0; i < keys.length; i += 200) {
    const ids = keys.slice(i, i + 200)
    const [{ docs: payments }, { docs: expenses }] = await Promise.all([
      payload.find({
        collection: 'money-payments', req, depth: 1, pagination: false, select: { account: true, direction: true },
        populate: { 'money-accounts': { invoice: true, stockPurchase: true } }, where: { id: { in: ids } },
      }),
      payload.find({
        collection: 'expenses', req, depth: 0, pagination: false, select: { cashPayment: true },
        where: { cashPayment: { in: ids }, status: { equals: 'confirmed' } },
      }),
    ])
    for (const payment of payments) {
      if (payment.direction === 'weOwe') {
        const isStockPurchase = typeof payment.account !== 'string' && payment.account?.stockPurchase
        sources.set(`payment:${payment.id}`, { kind: isStockPurchase ? 'stockPurchasesPaid' : 'moneyPaidToPeople' })
        continue
      }
      const invoice = typeof payment.account === 'string' ? undefined : payment.account?.invoice
      const invoiceId = typeof invoice === 'string' ? invoice : invoice?.id
      if (invoiceId) sources.set(`payment:${payment.id}`, { kind: 'salesReceived', invoiceId })
    }
    for (const expense of expenses) {
      if (typeof expense.cashPayment === 'string') sources.set(`payment:${expense.cashPayment}`, { kind: 'expensesPaid' })
    }
  }
  return sources
}
