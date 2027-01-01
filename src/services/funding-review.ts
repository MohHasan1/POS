import config from '@payload-config'
import { getPayload } from 'payload'
import { z } from 'zod'

import { resolveBusinessReportPeriod } from '@/lib/business-report-periods'
import type { BusinessReportFilter } from '@/lib/business-report-types'
import type { MarketProfile } from '@/lib/market'

import { postDirectStockPayment } from './cash-postings'
import { cashTransaction } from './cash-report'

export const fundingReviewSchema = z.object({
  kind: z.enum(['payment', 'expense', 'purchase']),
  id: z.string().min(1).max(160),
  updatedAt: z.iso.datetime(),
})

type ReviewInput = z.infer<typeof fundingReviewSchema>

export async function getFundingReview(filter: BusinessReportFilter, market: MarketProfile, now: Date) {
  const payload = await getPayload({ config })
  const { selected } = resolveBusinessReportPeriod(filter, market, now)
  const date = {
    ...(selected.start && { greater_than_equal: selected.start }),
    less_than_equal: now.toISOString(),
    ...(selected.end && { less_than: selected.end }),
  }
  const applicable = { countryCode: { equals: market.countryCode } }
  const excluded = { excludeFromCash: { equals: true } }
  // Earlier releases omitted non-cash methods from the cash ledger. Only an
  // explicit confirmation can introduce their value into the new totals.
  const unclassified = { registerMinor: { exists: false }, paymentMethod: { in: ['other', 'cheque'] } }
  const options = { depth: 0, pagination: false } as const
  const [payments, expenses, purchases] = await Promise.all([
    payload.find({ ...options, collection: 'money-payments', where: {
      ...applicable, or: [excluded, unclassified], status: { equals: 'confirmed' }, direction: { equals: 'weOwe' }, paymentDate: date,
    } }),
    payload.find({ ...options, collection: 'expenses', where: {
      ...applicable, or: [excluded, unclassified], status: { equals: 'confirmed' }, paymentStatus: { equals: 'paid' }, paidAt: date,
    } }),
    payload.find({ ...options, collection: 'stock-purchases', where: {
      ...applicable, ...excluded, directPaymentAccount: { exists: true }, postedAt: date,
    } }),
  ])
  return [
    ...payments.docs.map((row) => ({
      kind: 'payment' as const, id: row.id, updatedAt: row.updatedAt, date: row.paymentDate,
      name: row.personSnapshot.name, amount: row.amountMinor, bank: row.paymentMethod === 'bank_transfer',
    })),
    ...expenses.docs.map((row) => ({
      kind: 'expense' as const, id: row.id, updatedAt: row.updatedAt, date: row.paidAt ?? row.billDate,
      name: row.name, amount: row.totalMinor, bank: row.paymentMethod === 'bank',
    })),
    ...purchases.docs.map((row) => ({
      kind: 'purchase' as const, id: row.id, updatedAt: row.updatedAt, date: row.postedAt,
      name: row.number, amount: row.totalMinor, bank: row.directPaymentAccount === 'bank',
    })),
  ].sort((a, b) => b.date.localeCompare(a.date))
}

export type FundingReview = Awaited<ReturnType<typeof getFundingReview>>

export async function confirmFunding(input: ReviewInput) {
  const { kind, id, updatedAt } = fundingReviewSchema.parse(input)
  return cashTransaction(async (req) => {
    const { payload } = req
    const options = { id, req, depth: 0 }
    const data = { excludeFromCash: false, registerMinor: 0 }
    const validate = (record: { updatedAt: string; excludeFromCash?: boolean | null; registerMinor?: number | null; paymentMethod?: string | null }) => {
      const unclassified = record.registerMinor == null && (record.paymentMethod === 'other' || record.paymentMethod === 'cheque')
      if ((!record.excludeFromCash && !unclassified) || record.updatedAt !== updatedAt) throw new Error('This payment changed. Refresh and review it again.')
    }
    if (kind === 'payment') {
      const record = await payload.findByID({ ...options, collection: 'money-payments' })
      validate(record)
      if (record.status !== 'confirmed' || record.direction !== 'weOwe') throw new Error('Choose a confirmed outgoing payment.')
      await payload.update({ ...options, collection: 'money-payments', data })
    } else if (kind === 'expense') {
      const record = await payload.findByID({ ...options, collection: 'expenses' })
      validate(record)
      if (record.status !== 'confirmed' || record.paymentStatus !== 'paid') throw new Error('Choose a paid expense.')
      await payload.update({ ...options, collection: 'expenses', data })
    } else {
      const record = await payload.findByID({ ...options, collection: 'stock-purchases' })
      validate(record)
      if (!record.directPaymentAccount) throw new Error('Choose a paid purchase.')
      const updated = await payload.update({ ...options, collection: 'stock-purchases', data })
      await postDirectStockPayment(req, updated, record.directPaymentAccount)
    }
  })
}
