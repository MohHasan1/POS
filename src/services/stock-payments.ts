import config from '@payload-config'
import { getPayload } from 'payload'

import { dateInputToISOString, getPeriodBounds } from '@/lib/calendar'
import type { MarketProfile } from '@/lib/market'
import type { MoneyPayment } from '@/payload-types'
import { getExtraPaymentAmounts } from './money-document-payments'

export type StockPayment = {
  id: string
  purchaseId: string
  purchaseNumber: string
  paidOn: string
  recordedAt: string
  amountMinor: number
  method: MoneyPayment['paymentMethod']
  supplier?: string | null
  reference?: string | null
  purchaseReference?: string | null
}

export async function getDailyStockPayments(market: MarketProfile, date: string): Promise<StockPayment[]> {
  const payload = await getPayload({ config })
  const { todayStart, nextDayStart } = getPeriodBounds(market, new Date(dateInputToISOString(date, market)))
  const withinDay = { greater_than_equal: todayStart.toISOString(), less_than: nextDayStart.toISOString() }
  const countryCode = { equals: market.countryCode }
  const [{ docs: direct }, { docs: linked }] = await Promise.all([
    payload.find({
      collection: 'stock-purchases',
      depth: 0,
      pagination: false,
      where: { countryCode, postedAt: withinDay, directPaymentAccount: { exists: true }, totalMinor: { greater_than: 0 } },
      select: { number: true, postedAt: true, createdAt: true, totalMinor: true, directPaymentAccount: true, supplierName: true, reference: true },
    }),
    payload.find({
      collection: 'money-payments',
      depth: 2,
      pagination: false,
      where: {
        countryCode, paymentDate: withinDay, status: { equals: 'confirmed' }, direction: { equals: 'weOwe' },
        'account.stockPurchase': { exists: true },
      },
      select: { account: true, paymentDate: true, createdAt: true, amountMinor: true, paymentMethod: true, reference: true },
      populate: { 'money-accounts': { stockPurchase: true, originalAmountMinor: true }, 'stock-purchases': { number: true, supplierName: true, reference: true } },
    }),
  ])
  const payments: StockPayment[] = direct.map((purchase) => ({
    id: 'purchase:' + purchase.id,
    purchaseId: purchase.id,
    purchaseNumber: purchase.number,
    paidOn: purchase.postedAt,
    recordedAt: purchase.createdAt,
    amountMinor: purchase.totalMinor,
    method: purchase.directPaymentAccount === 'bank' ? 'bank_transfer' : 'cash',
    supplier: purchase.supplierName,
    purchaseReference: purchase.reference,
  }))
  const extra = await getExtraPaymentAmounts(payload, linked.flatMap(({ account }) => typeof account === 'string' ? [] : [account]))
  for (const payment of linked) {
    const purchase = typeof payment.account === 'string' ? undefined : payment.account?.stockPurchase
    const amountMinor = payment.amountMinor - (extra.get(payment.id) ?? 0)
    if (!purchase || typeof purchase === 'string' || !amountMinor) continue
    payments.push({
      id: 'payment:' + payment.id,
      purchaseId: purchase.id,
      purchaseNumber: purchase.number,
      paidOn: payment.paymentDate,
      recordedAt: payment.createdAt,
      amountMinor,
      method: payment.paymentMethod,
      supplier: purchase.supplierName,
      reference: payment.reference,
      purchaseReference: purchase.reference,
    })
  }
  return payments.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt) || a.id.localeCompare(b.id))
}
