import { dateInputToISOString, todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { canMoveSalePayment, type SaleDateChange } from '@/lib/historical-sale-date'
import { getDocumentMarket, type MarketProfile } from '@/lib/market'
import { validateMoneyTimeline } from '@/lib/money-ledger'
import type { Invoice, MoneyAccount } from '@/payload-types'

import { reconcileClosingAfterReceiptChange } from './cash-closing'
import { cashPaymentTime, rescheduleInvoiceReceipt, type CashRequest } from './cash-postings'
import { getCorrectableSale } from './historical-sale-corrections'
import { getRecordAdditions } from './money-additions'
import { withStockTransaction } from './stock-ledger'

async function moveReceivable(
  req: CashRequest, account: MoneyAccount, input: SaleDateChange, issuedAt: string, market: MarketProfile,
) {
  const { payload } = req
  const { docs: payments } = await payload.find({
    collection: 'money-payments', req, depth: 0, pagination: false,
    where: { account: { equals: account.id }, status: { equals: 'confirmed' } },
  })
  const selected = new Set(input.paymentIds)
  const moving = payments.filter((payment) => selected.has(payment.id) &&
    canMoveSalePayment(payment, input.originalDate, market))
  if (moving.length !== selected.size) return 'changed' as const
  if (account.dueDate && toMarketDateInput(account.dueDate, market) < input.saleDate) return 'afterDueDate' as const

  const additions = await getRecordAdditions(payload, account, req)
  const datedPayments = payments.map((payment) => selected.has(payment.id)
    ? { ...payment, paymentDate: issuedAt } : payment)
  try {
    validateMoneyTimeline({ ...account, recordDate: issuedAt }, additions, datedPayments)
  } catch {
    return 'entryConflict' as const
  }

  await payload.update({
    collection: 'money-accounts', id: account.id, req, depth: 0, data: { recordDate: issuedAt },
  })
  for (const payment of moving) {
    await payload.update({
      collection: 'money-payments', id: payment.id, req, depth: 0, data: { paymentDate: issuedAt },
    })
  }
}

async function moveSale(
  req: CashRequest, invoice: Invoice, input: SaleDateChange, issuedAt: string, market: MarketProfile,
) {
  const { payload } = req
  const { docs: [account] } = await payload.find({
    collection: 'money-accounts', req, depth: 0, limit: 1,
    where: { invoice: { equals: invoice.id }, status: { equals: 'confirmed' } },
  })
  if (account) {
    const error = await moveReceivable(req, account, input, issuedAt, market)
    if (error) return error
  } else {
    if (input.paymentIds.length) return 'changed' as const
    await rescheduleInvoiceReceipt(req, invoice, cashPaymentTime(issuedAt, market, new Date()))
  }
  await payload.update({
    collection: 'invoices', id: invoice.id, req, depth: 0, overrideAccess: true,
    data: { issuedAt, issuedAtPrecision: 'dateOnly' },
  })
}

export function correctHistoricalSaleDate(input: SaleDateChange) {
  return withStockTransaction(async (req) => {
    const invoice = await getCorrectableSale(req, input.invoiceId)
    if (!invoice) return 'notHistorical' as const
    const market = getDocumentMarket(invoice)
    if (input.originalDate !== toMarketDateInput(invoice.issuedAt, market)) return 'changed' as const
    if (input.saleDate > todayDateInput(market)) return 'futureDate' as const
    if (input.saleDate === input.originalDate) return 'sameDate' as const
    let issuedAt: string
    try {
      issuedAt = dateInputToISOString(input.saleDate, market)
    } catch {
      return 'invalidDate' as const
    }

    // Recalculate both closings around the same transfer, keeping each day's counted cash intact.
    return reconcileClosingAfterReceiptChange(req, market, invoice.issuedAt, () =>
      reconcileClosingAfterReceiptChange(req, market, issuedAt, () =>
        moveSale(req, invoice, input, issuedAt, market)))
  })
}
