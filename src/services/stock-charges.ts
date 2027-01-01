import { dateInputToISOString, todayDateInput } from '@/lib/calendar'
import { getDocumentMarket } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import type { StockChargeInput } from '@/lib/stock'
import type { Expense, StockPurchase } from '@/payload-types'

import type { StockRequest } from './stock-ledger'

export async function getPurchaseCharges(req: StockRequest, purchaseId: string) {
  const { docs } = await req.payload.find({
    collection: 'expenses', req, depth: 0, pagination: false, sort: ['createdAt', 'id'],
    where: { stockPurchase: { equals: purchaseId }, status: { equals: 'confirmed' } },
  })
  return docs
}

export function chargeInputs(purchase: StockPurchase, expenses: Expense[]): StockChargeInput[] {
  const market = getDocumentMarket(purchase)
  return expenses.map((expense) => ({
    id: expense.id,
    productId: moneyRelationId(expense.chargeProduct),
    description: expense.name,
    amountMinor: expense.totalMinor,
    method: expense.paymentStatus === 'paid' && expense.paymentMethod === 'bank' ? 'bank'
      : expense.paymentStatus === 'paid' ? 'cash' : 'unpaid',
    paidOn: expense.paidAt ? todayDateInput(market, new Date(expense.paidAt)) : undefined,
    registerMinor: expense.registerMinor ?? undefined,
    countInMoneyOut: !expense.excludeFromCash,
  }))
}

export async function savePurchaseCharges(req: StockRequest, purchase: StockPurchase, charges: StockChargeInput[], existing: Expense[] = []) {
  const market = getDocumentMarket(purchase)
  const day = todayDateInput(market)
  const previous = new Map(existing.map((expense) => [expense.id, expense]))
  const ids = new Set<string>()
  for (const charge of charges) {
    if (ids.has(charge.id)) throw new Error('Each extra charge must be entered once.')
    ids.add(charge.id)
    const current = previous.get(charge.id)
    if (charge.method === 'unpaid' && charge.registerMinor != null) throw new Error('An unpaid charge cannot use register cash.')
    if (charge.paidOn && charge.paidOn > day) throw new Error('The charge payment date cannot be in the future.')
    if (current && moneyRelationId(current.stockPurchase) !== purchase.id) throw new Error('Choose a charge for this purchase.')
    const data = {
      stockPurchase: purchase.id, name: charge.description, reference: purchase.number,
      chargeProduct: charge.productId ?? null,
      totalMinor: charge.amountMinor, netMinor: charge.amountMinor, vatMinor: 0,
      paymentStatus: charge.method === 'unpaid' ? 'unpaid' as const : 'paid' as const,
      paymentMethod: charge.method === 'unpaid' ? null : charge.method,
      paidAt: charge.paidOn ? dateInputToISOString(charge.paidOn, market) : null,
      affectsProfit: false,
      registerMinor: charge.method === 'unpaid' ? null : charge.registerMinor ?? null,
      excludeFromCash: charge.method !== 'unpaid' && charge.registerMinor == null && charge.countInMoneyOut === false,
    }
    if (current) {
      await req.payload.update({ collection: 'expenses', req, depth: 0, id: current.id, data })
    } else {
      await req.payload.create({
        collection: 'expenses', req, depth: 0,
        data: {
          ...data, id: charge.id, idempotencyKey: 'stock-charge:' + charge.id, recordType: 'variable',
          status: 'confirmed', categorySnapshot: { name: 'Stock charges' },
          billDate: dateInputToISOString(todayDateInput(market, new Date(purchase.postedAt)), market),
          countryCode: purchase.countryCode, currencyCode: purchase.currencyCode,
          currencyMinorUnitDigits: purchase.currencyMinorUnitDigits, timeZone: purchase.timeZone,
        },
      })
    }
  }
  for (const expense of existing) {
    if (!ids.has(expense.id)) await req.payload.update({
      collection: 'expenses', req, depth: 0, id: expense.id,
      data: { status: 'voided', voidReason: 'Removed during purchase correction' },
    })
  }
}
