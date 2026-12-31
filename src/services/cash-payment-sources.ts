import { moneyRelationId } from '@/lib/money-accounts'
import type { CashLedger, MoneyAccount } from '@/payload-types'

import type { CashRequest } from './cash-postings'
import type { PaymentSource } from './cash-report-ledger'
import { getDocumentPaymentAmounts } from './money-document-payments'

function invoicePaymentSource(account: Pick<MoneyAccount, 'invoice' | 'originalAmountMinor'> | string | null | undefined): PaymentSource | undefined {
  if (!account || typeof account === 'string') return
  const invoiceId = moneyRelationId(account.invoice)
  if (invoiceId) return { kind: 'salesReceived', invoiceId, collectionAmountMinor: account.originalAmountMinor }
}

export async function getPaymentSources(payload: CashRequest['payload'], rows: CashLedger[], req?: CashRequest) {
  const keys = [...new Set(rows.flatMap(({ source }) =>
    source?.startsWith('payment:') ? [source.slice('payment:'.length)] : []))]
  const sources = new Map<string, PaymentSource>()
  for (let i = 0; i < keys.length; i += 200) {
    const ids = keys.slice(i, i + 200)
    const [{ docs: payments }, { docs: expenses }] = await Promise.all([
      payload.find({
        collection: 'money-payments', req, depth: 1, pagination: false, select: { account: true, direction: true, amountMinor: true },
        populate: { 'money-accounts': { invoice: true, originalAmountMinor: true, stockPurchase: true, kind: true, recordDate: true } },
        where: { id: { in: ids } },
      }),
      payload.find({
        collection: 'expenses', req, depth: 0, pagination: false, select: { cashPayment: true },
        where: { cashPayment: { in: ids }, status: { equals: 'confirmed' } },
      }),
    ])
    const { extra, stock } = await getDocumentPaymentAmounts(payload, payments.flatMap(({ account }) => typeof account === 'string' ? [] : [account]), req)
    const stockIds = new Set(stock.map(({ paymentId }) => paymentId))
    for (const payment of payments) {
      const extraMinor = extra.get(payment.id)
      const fullyExtra = extraMinor === payment.amountMinor
      if (payment.direction === 'weOwe') {
        const isStockPurchase = stockIds.has(payment.id)
        sources.set(`payment:${payment.id}`, isStockPurchase && !fullyExtra
          ? { kind: 'stockPurchasesPaid', extraMinor } : { kind: 'moneyPaidToPeople' })
        continue
      }
      const source = invoicePaymentSource(payment.account)
      if (source && !fullyExtra) sources.set(`payment:${payment.id}`, { ...source, extraMinor })
    }
    for (const expense of expenses) {
      if (typeof expense.cashPayment === 'string') sources.set(`payment:${expense.cashPayment}`, { kind: 'expensesPaid' })
    }
  }
  return sources
}
