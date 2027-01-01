import type { Payload } from 'payload'

import { getPeriodBounds } from '@/lib/calendar'
import type { MarketProfile } from '@/lib/market'
import type { CashLedger } from '@/payload-types'

import { getPaymentSources } from './cash-payment-sources'
import { cashLedgerExcludingSalesVat, receiptInvoiceId, summarizeCashActivity, summarizeMoneyOut } from './cash-report-ledger'
import type { CashRequest } from './cash-postings'

const batchSize = 200

async function earlierInvoiceReceipts(
  payload: Payload, invoiceIds: string[], countryCode: MarketProfile['countryCode'],
  start: string, req?: CashRequest,
) {
  const history: CashLedger[] = []
  for (let offset = 0; offset < invoiceIds.length; offset += batchSize) {
    const ids = invoiceIds.slice(offset, offset + batchSize)
    const sources = ids.map((id) => `sale:${id}`)
    const { docs: accounts } = await payload.find({
      collection: 'money-accounts', req, depth: 0, pagination: false, select: { id: true },
      where: { invoice: { in: ids } },
    })
    if (accounts.length) {
      const { docs: payments } = await payload.find({
        collection: 'money-payments', req, depth: 0, pagination: false, select: { id: true },
        where: { account: { in: accounts.map(({ id }) => id) }, direction: { equals: 'owedToUs' } },
      })
      sources.push(...payments.map(({ id }) => `payment:${id}`))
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
    const history = await earlierInvoiceReceipts(payload, invoiceIds, market.countryCode, start, req)
    const earlierSources = await getPaymentSources(payload, history, req)
    for (const [key, source] of earlierSources) paymentSources.set(key, source)
    rows = (await cashLedgerExcludingSalesVat(payload, [...history, ...docs], paymentSources, () => null, req))
      .filter(({ effectiveAt }) => effectiveAt >= start)
  }
  return { ...summarizeCashActivity(rows, paymentSources).breakdown, moneyOut: summarizeMoneyOut(docs, paymentSources) }
}
