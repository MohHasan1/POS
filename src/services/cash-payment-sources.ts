import { affectsOperatingProfit } from '@/lib/payment-funding'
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
  const expenseIds = [...new Set(rows.flatMap(({ source }) =>
    source?.startsWith('expense:') ? [source.slice('expense:'.length)] : []))]
  const expenseFields = {
    recordType: true, affectsProfit: true, stockPurchase: true, cashPayment: true,
    name: true, categorySnapshot: true, note: true,
  } as const
  for (let i = 0; i < expenseIds.length; i += 200) {
    const { docs } = await payload.find({
      collection: 'expenses', req, depth: 0, pagination: false, select: expenseFields,
      where: { id: { in: expenseIds.slice(i, i + 200) } },
    })
    for (const expense of docs) {
      sources.set('expense:' + expense.id, {
        kind: 'expensesPaid', affectsProfit: affectsOperatingProfit(expense), category: expense.categorySnapshot.name,
        purchaseId: moneyRelationId(expense.stockPurchase), note: expense.note ?? undefined,
      })
    }
  }
  for (let i = 0; i < keys.length; i += 200) {
    const ids = keys.slice(i, i + 200)
    const [{ docs: payments }, { docs: expenses }] = await Promise.all([
      payload.find({
        collection: 'money-payments', req, depth: 1, pagination: false, select: { account: true, direction: true, amountMinor: true, paymentMethod: true, note: true, stockPurchase: true, affectsProfit: true, profitExpenseMinor: true },
        populate: { 'money-accounts': { invoice: true, originalAmountMinor: true, stockPurchase: true, kind: true, recordDate: true, recordNumber: true } },
        where: { id: { in: ids } },
      }),
      payload.find({
        collection: 'expenses', req, depth: 0, pagination: false, select: expenseFields,
        where: { cashPayment: { in: ids }, status: { equals: 'confirmed' } },
      }),
    ])
    const { extra, stock } = await getDocumentPaymentAmounts(payload, payments.flatMap(({ account }) => typeof account === 'string' ? [] : [account]), req)
    const stockIds = new Set(stock.map(({ paymentId }) => paymentId))
    for (const payment of payments) {
      const extraMinor = extra.get(payment.id)
      const fullyExtra = extraMinor === payment.amountMinor
      if (payment.direction === 'weOwe') {
        const method = payment.paymentMethod === 'bank_transfer' ? 'bank' : payment.paymentMethod === 'cash' ? 'cash' : 'other'
        const isStockPurchase = stockIds.has(payment.id)
        sources.set(`payment:${payment.id}`, {
          kind: isStockPurchase && !fullyExtra ? 'stockPurchasesPaid' : 'moneyPaidToPeople',
          extraMinor: isStockPurchase && !fullyExtra ? extraMinor : undefined,
          method,
          affectsProfit: !!payment.affectsProfit,
          profitExpenseMinor: payment.profitExpenseMinor ?? 0,
          recordId: moneyRelationId(payment.account),
          recordNumber: typeof payment.account === 'object' ? payment.account.recordNumber : undefined,
          purchaseId: moneyRelationId(payment.stockPurchase),
          note: payment.note ?? undefined,
        })
        continue
      }
      const source = invoicePaymentSource(payment.account)
      if (source && !fullyExtra) sources.set(`payment:${payment.id}`, { ...source, extraMinor })
    }
    for (const expense of expenses) {
      const key = 'payment:' + moneyRelationId(expense.cashPayment)
      sources.set(key, {
        ...sources.get(key), kind: 'expensesPaid', profitExpenseMinor: undefined, affectsProfit: affectsOperatingProfit(expense),
        category: expense.categorySnapshot.name, expenseName: expense.name, note: expense.note ?? undefined,
      })
    }
  }
  return sources
}
