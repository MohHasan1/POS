import type { Payload } from 'payload'

import { getPeriodBounds } from '@/lib/calendar'
import type { MarketProfile } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import type { CashLedger } from '@/payload-types'

import { getPaymentSources, invoicePaymentSource } from './cash-payment-sources'
import { cashLedgerExcludingSalesVat, receiptInvoiceId, summarizeCashActivity, type PaymentSource } from './cash-report-ledger'
import type { CashRequest } from './cash-postings'

const batchSize = 200

async function earlierInvoiceReceipts(
  payload: Payload, invoiceIds: string[], countryCode: MarketProfile['countryCode'],
  start: string, paymentSources: Map<string, PaymentSource>, req?: CashRequest,
) {
  const history: CashLedger[] = []
  for (let offset = 0; offset < invoiceIds.length; offset += batchSize) {
    const ids = invoiceIds.slice(offset, offset + batchSize)
    const sources = ids.map((id) => `sale:${id}`)
    const { docs: accounts } = await payload.find({
      collection: 'money-accounts', req, depth: 0, pagination: false, select: { invoice: true, originalAmountMinor: true },
      where: { invoice: { in: ids } },
    })
    if (accounts.length) {
      const accountById = new Map(accounts.map((account) => [account.id, account]))
      const { docs: payments } = await payload.find({
        collection: 'money-payments', req, depth: 0, pagination: false, select: { account: true },
        where: { account: { in: [...accountById.keys()] }, direction: { equals: 'owedToUs' } },
      })
      for (const payment of payments) {
        const paymentSource = invoicePaymentSource(accountById.get(moneyRelationId(payment.account) ?? ''))
        if (!paymentSource) continue
        const source = `payment:${payment.id}`
        sources.push(source)
        paymentSources.set(source, paymentSource)
      }
    }
    for (let index = 0; index < sources.length; index += batchSize) {
      const { docs } = await payload.find({
        collection: 'cash-ledger', req, depth: 0, pagination: false,
        where: {
          countryCode: { equals: countryCode },
          effectiveAt: { less_than: start },
          source: { in: sources.slice(index, index + batchSize) },
        },
      })
      history.push(...docs)
    }
  }
  return history
}

export async function getTodayCashActivity(payload: Payload, market: MarketProfile, now: Date, req?: CashRequest) {
  const start = getPeriodBounds(market, now).todayStart.toISOString()
  const { docs } = await payload.find({
    collection: 'cash-ledger', req, depth: 0, pagination: false,
    where: {
      countryCode: { equals: market.countryCode },
      effectiveAt: { greater_than_equal: start, less_than: now.toISOString() },
      kind: { not_equals: 'opening' },
    },
  })
  const paymentSources = await getPaymentSources(payload, docs, req)
  const invoiceIds = [...new Set(docs.flatMap(({ source }) => receiptInvoiceId(source, paymentSources) ?? []))]
  let rows = docs
  if (market.taxMode === 'saudiVat' && (invoiceIds.length || docs.some(({ cashVatMinor, bankVatMinor }) => cashVatMinor != null || bankVatMinor != null))) {
    // Earlier payments on these invoices affect the VAT allocated to today's receipts.
    const history = await earlierInvoiceReceipts(payload, invoiceIds, market.countryCode, start, paymentSources, req)
    rows = (await cashLedgerExcludingSalesVat(payload, [...history, ...docs], paymentSources, () => null, req))
      .filter(({ effectiveAt }) => effectiveAt >= start)
  }
  return summarizeCashActivity(rows, paymentSources).breakdown
}
