import config from '@payload-config'
import { getPayload } from 'payload'

import { distributeRegister, paymentFunding } from '@/lib/payment-funding'
import { dateInputToISOString, getPeriodBounds } from '@/lib/calendar'
import type { MarketProfile } from '@/lib/market'
import type { MoneyPayment } from '@/payload-types'
import { getDocumentPaymentAmounts } from './money-document-payments'

export type StockPayment = {
  id: string
  purchaseId: string
  purchaseNumber: string
  paidOn: string
  recordedAt: string
  amountMinor: number
  registerMinor: number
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
      select: { number: true, postedAt: true, createdAt: true, totalMinor: true, directPaymentAccount: true, supplierName: true, reference: true, excludeFromCash: true, registerMinor: true },
    }),
    payload.find({
      collection: 'money-payments',
      depth: 1,
      pagination: false,
      where: {
        countryCode, paymentDate: withinDay, status: { equals: 'confirmed' }, direction: { equals: 'weOwe' },
        'account.kind': { equals: 'supplierCredit' },
      },
      select: { account: true, paymentDate: true, createdAt: true, amountMinor: true, paymentMethod: true, reference: true, excludeFromCash: true, registerMinor: true },
      populate: { 'money-accounts': { stockPurchase: true, originalAmountMinor: true, kind: true, recordDate: true } },
    }),
  ])
  const payments: StockPayment[] = direct.filter(({ excludeFromCash }) => !excludeFromCash).map((purchase) => ({
    id: 'purchase:' + purchase.id,
    purchaseId: purchase.id,
    purchaseNumber: purchase.number,
    paidOn: purchase.postedAt,
    recordedAt: purchase.createdAt,
    amountMinor: purchase.totalMinor,
    registerMinor: paymentFunding(purchase.totalMinor, purchase.directPaymentAccount, purchase.registerMinor).register,
    method: purchase.directPaymentAccount === 'bank' ? 'bank_transfer' : 'cash',
    supplier: purchase.supplierName,
    purchaseReference: purchase.reference,
  }))
  const { stock } = await getDocumentPaymentAmounts(payload, linked.flatMap(({ account }) => typeof account === 'string' ? [] : [account]))
  const byId = new Map(linked.filter(({ excludeFromCash }) => !excludeFromCash).map((payment) => [payment.id, payment]))
  const ids = [...new Set(stock.filter(({ paymentId }) => byId.has(paymentId)).map(({ purchaseId }) => purchaseId))]
  const purchases = new Map<string, { number: string; supplierName?: string | null; reference?: string | null }>()
  for (let index = 0; index < ids.length; index += 150) {
    const { docs } = await payload.find({
      collection: 'stock-purchases', depth: 0, pagination: false,
      where: { id: { in: ids.slice(index, index + 150) } }, select: { number: true, supplierName: true, reference: true },
    })
    for (const purchase of docs) purchases.set(purchase.id, purchase)
  }
  const groups = new Map<string, typeof stock>()
  for (const allocation of stock) {
    const group = groups.get(allocation.paymentId) ?? []
    group.push(allocation)
    groups.set(allocation.paymentId, group)
  }
  const shares = new Map<typeof stock[number], number>()
  for (const [paymentId, group] of groups) {
    const payment = byId.get(paymentId)
    if (!payment) continue
    const register = paymentFunding(payment.amountMinor, payment.paymentMethod, payment.registerMinor).register
    const parts = group.map(({ amountMinor }) => amountMinor)
    const other = payment.amountMinor - parts.reduce((sum, part) => sum + part, 0)
    const split = distributeRegister([...parts, other], register)
    group.forEach((allocation, index) => shares.set(allocation, split[index]))
  }
  for (const allocation of stock) {
    const { paymentId, purchaseId, amountMinor } = allocation
    const payment = byId.get(paymentId)
    const purchase = purchases.get(purchaseId)
    if (!purchase || !payment) continue
    payments.push({
      id: 'payment:' + payment.id + (groups.get(paymentId)?.length === 1 ? '' : ':' + purchaseId),
      purchaseId,
      purchaseNumber: purchase.number,
      paidOn: payment.paymentDate,
      recordedAt: payment.createdAt,
      amountMinor,
      registerMinor: shares.get(allocation) ?? 0,
      method: payment.paymentMethod,
      supplier: purchase.supplierName,
      reference: payment.reference,
      purchaseReference: purchase.reference,
    })
  }
  return payments.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt) || a.id.localeCompare(b.id))
}
