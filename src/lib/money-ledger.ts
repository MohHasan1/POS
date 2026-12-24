import type { MoneyAccount, MoneyAddition, MoneyPayment } from '@/payload-types'

import type { MoneyCredit } from './money-types'

export const maxMoneyMinor = 99_999_999_999

export function moneyBalance(totalAdded: number, paid: number, credit?: MoneyCredit) {
  const settled = Math.max(0, paid + (credit?.carriedMinor ?? 0) - (credit?.setAsideMinor ?? 0))
  return Math.max(0, totalAdded - (credit?.reductionMinor ?? 0) - settled)
}

export function addedAmount(opening: number, additions: MoneyAddition[]) {
  return additions.reduce((total, entry) => entry.status === 'confirmed' ? total + entry.amountMinor : total, opening)
}

// A later addition cannot fund an earlier payment. On one day, additions come first.
export function validateMoneyTimeline(
  account: Pick<MoneyAccount, 'recordDate' | 'originalAmountMinor'>,
  additions: MoneyAddition[],
  payments: Pick<MoneyPayment, 'paymentDate' | 'amountMinor'>[],
) {
  const dates = new Map<string, number>()
  function apply(date: string, amount: number) {
    if (date < account.recordDate) throw new Error('The record date cannot be after an existing entry.')
    dates.set(date, (dates.get(date) ?? 0) + amount)
  }
  for (const addition of additions) {
    if (addition.status === 'confirmed') apply(addition.entryDate, addition.amountMinor)
  }
  for (const payment of payments) apply(payment.paymentDate, -payment.amountMinor)
  let balance = account.originalAmountMinor
  for (const date of [...dates.keys()].sort()) {
    balance += dates.get(date)!
    if (balance < 0) throw new Error('This would make the balance negative on an earlier date. Check the amounts and dates.')
  }
}
