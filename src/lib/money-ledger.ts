import type { MoneyAccount, MoneyAddition, MoneyPayment } from '@/payload-types'

import type { EditableMoneyRow, MoneyCredit, MoneyLedgerRow } from './money-types'

export const maxMoneyMinor = 99_999_999_999

export function purchaseEntryDescription(number: string, note?: string | null) {
  return [number, note].filter(Boolean).join(' · ').slice(0, 500)
}

export function additionDescription({ description, stockPurchase }: MoneyAddition) {
  if (!stockPurchase || typeof stockPurchase === 'string') return description
  const prefix = stockPurchase.number + ' · '
  if (description === stockPurchase.number) return ''
  return description.startsWith(prefix) ? description.slice(prefix.length) : description
}

export function moneyEntryDetails(row: EditableMoneyRow, account: MoneyAccount) {
  switch (row.kind) {
    case 'opening':
      return { amountMinor: row.amountMinor, description: account.note ?? '', updatedAt: account.updatedAt, amountLock: row.amountLock }
    case 'addition':
      return { amountMinor: row.addition.amountMinor, description: additionDescription(row.addition),
        updatedAt: row.addition.updatedAt, amountLock: row.addition.stockPurchase ? 'document' as const : undefined }
    case 'payment':
      return { amountMinor: row.payment.amountMinor, description: row.payment.note ?? '', updatedAt: row.payment.updatedAt, amountLock: row.amountLock }
  }
}

export function openingAmountLock(account: MoneyAccount) {
  if (account.invoice || account.stockPurchase) return 'document'
  if (account.products?.length) return 'products'
}

export function moneyLedgerAmounts(row: MoneyLedgerRow) {
  if (row.kind === 'opening') return { added: row.amountMinor }
  if (row.kind === 'addition') return { added: row.addition.amountMinor }
  if (row.kind === 'payment') return { paid: row.payment.amountMinor }
  return { added: undefined, paid: undefined }
}

export function isVoidedMoneyRow(row: MoneyLedgerRow, status: MoneyAccount['status']) {
  if (row.kind === 'opening') return status === 'voided'
  if (row.kind === 'addition') return row.addition.status === 'voided'
  return row.kind === 'payment' && row.payment.status === 'voided'
}

export function moneyBalance(totalAdded: number, paid: number, credit?: MoneyCredit) {
  const settled = Math.max(0, paid + (credit?.carriedMinor ?? 0) - (credit?.setAsideMinor ?? 0))
  return Math.max(0, totalAdded - (credit?.reductionMinor ?? 0) - settled)
}

// Payments settle the original document first. Only the excess pays later ledger additions.
export function documentPaymentLimit(original: number, credit?: MoneyCredit) {
  return Math.max(0, original - (credit?.reductionMinor ?? 0) - (credit?.carriedMinor ?? 0) + (credit?.setAsideMinor ?? 0))
}

export function documentPayments<T extends Pick<MoneyPayment, 'id' | 'paymentDate' | 'createdAt' | 'amountMinor' | 'status'>>(
  payments: T[], limit: number,
) {
  const ordered = payments.filter(({ status }) => status === 'confirmed').sort((a, b) =>
    a.paymentDate.localeCompare(b.paymentDate) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  const applied: T[] = []
  for (const payment of ordered) {
    if (!limit) break
    const amountMinor = Math.min(limit, payment.amountMinor)
    applied.push(amountMinor === payment.amountMinor ? payment : { ...payment, amountMinor })
    limit -= amountMinor
  }
  return applied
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
