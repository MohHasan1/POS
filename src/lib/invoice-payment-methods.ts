import type { InvoiceCreditNote } from '@/payload-types'

import { readCreditFunding } from './invoice-credit'
import type { Dictionary } from './localization'
import type { MoneyPaymentMethod } from './money-types'

const methodOrder: MoneyPaymentMethod[] = ['cash', 'bank_transfer', 'cheque', 'other']

export function invoicePaymentMethods(
  receipt: { cashMinor: number; bankMinor: number } | undefined,
  payments: Iterable<MoneyPaymentMethod>,
  carry?: Pick<InvoiceCreditNote, 'funding'>,
) {
  const methods = new Set(payments)
  const carried = carry && readCreditFunding(carry).carried
  if ((receipt?.cashMinor ?? 0) > 0 || (carried?.cashMinor ?? 0) > 0) methods.add('cash')
  if ((receipt?.bankMinor ?? 0) > 0 || (carried?.bankMinor ?? 0) > 0) methods.add('bank_transfer')
  return methodOrder.filter((method) => methods.has(method))
}

export function invoicePaymentMethodLabel(
  dictionary: Dictionary,
  methods: MoneyPaymentMethod[] = [],
  bankPaymentPending?: boolean,
) {
  const labels = methods.map((method) =>
    method === 'bank_transfer' ? (bankPaymentPending ? dictionary.bankPaymentPending : dictionary.payrollBank) : dictionary[`payment_${method}`],
  )
  if (bankPaymentPending && !methods.includes('bank_transfer')) labels.push(dictionary.bankPaymentPending)
  return labels.join(' / ') || '—'
}
