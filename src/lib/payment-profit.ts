import type { MoneyAccount } from '@/payload-types'

import { isLoan } from './money-accounts'
import type { MoneyRecordSummary } from './money-types'
import { allocateSupplierPayments, type SupplierAddition, type SupplierPayment } from './supplier-payments'

export function eligibleExpense(
  account: MoneyAccount, additions: SupplierAddition[], payments: SupplierPayment[], payment: SupplierPayment,
) {
  if (account.direction !== 'weOwe' || isLoan(account.kind) || payment.stockPurchase) return 0
  if (!account.stockPurchase && !additions.some((entry) => entry.stockPurchase && entry.status === 'confirmed')) {
    return payment.amountMinor
  }
  const allocations = allocateSupplierPayments(account, additions, [...payments.filter(({ id }) => id !== payment.id), payment])
  const stock = allocations.reduce((total, row) => row.paymentId === payment.id ? total + row.amountMinor : total, 0)
  return payment.amountMinor - stock
}

export function previewPaymentExpense(record: MoneyRecordSummary, amountMinor: number, paymentDate: string) {
  if (amountMinor <= 0 || amountMinor > record.remainingMinor) return 0
  const timeline = record.supplierTimeline
  try {
    return eligibleExpense(record.account, timeline?.additions ?? [], timeline?.payments ?? [], {
      id: 'preview', paymentDate, amountMinor, status: 'confirmed', createdAt: '9999-12-31T23:59:59.999Z',
    })
  } catch {
    // A backdated payment can fall before the delivery. The server validates the timeline.
    return null
  }
}
