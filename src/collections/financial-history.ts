import type { CollectionBeforeChangeHook } from 'payload'

import { paymentFunding } from '@/lib/payment-funding'
import type { Expense, MoneyPayment } from '@/payload-types'

export const retainFinancialHistory: CollectionBeforeChangeHook<Expense | MoneyPayment> = ({
  data, originalDoc, operation,
}) => {
  const current = { ...originalDoc, ...data } as Expense | MoneyPayment
  const expense = 'billDate' in current
  if (expense && (current.recordType === 'capital' || current.stockPurchase)) Object.assign(data, { affectsProfit: false })
  if (current.registerMinor != null) {
    if (current.excludeFromCash || (expense && current.paymentStatus !== 'paid') ||
      (!expense && current.direction !== 'weOwe')) {
      throw new Error('Choose a valid payment source.')
    }
    paymentFunding(expense ? current.totalMinor : current.amountMinor, current.paymentMethod, current.registerMinor)
  }

  delete data.correctionHistory
  if (operation !== 'update' || !originalDoc) return data
  const fields = [
    'status', 'billDate', 'paymentDate', 'paidAt', 'amountMinor', 'totalMinor', 'vatMinor',
    'paymentMethod', 'paymentStatus', 'registerMinor', 'excludeFromCash', 'affectsProfit',
    'cashPayment', 'recordType', 'categorySnapshot', 'name', 'reference', 'note',
  ]
  const previous = Object.fromEntries(fields.filter((key) => key in originalDoc).map((key) => [key, Reflect.get(originalDoc, key)]))
  if (fields.some((key) => key in data && JSON.stringify(Reflect.get(data, key)) !== JSON.stringify(previous[key]))) {
    const history = Array.isArray(originalDoc.correctionHistory) ? originalDoc.correctionHistory : []
    data.correctionHistory = [...history, { changedAt: new Date().toISOString(), previous }]
  }
  return data
}
