import {
  addedAmount, documentPaymentLimit, isVoidedMoneyRow, maxMoneyMinor, moneyEntryDetails, validateMoneyTimeline,
} from '@/lib/money-ledger'
import { eligibleExpense } from '@/lib/payment-profit'
import { allocateSupplierPayments } from '@/lib/supplier-payments'
import { moneyEntryEditSchema } from '@/lib/money-record-details'
import type { EditableMoneyRow, MoneyAccountView, MoneyEntryEdit } from '@/lib/money-types'

import { postMoneyAdvance } from './cash-postings'
import { cashTransaction } from './cash-report'
import { saveMoneyPaymentCorrection } from './money'
import { getMoneyRecord } from './money-record'

function validateAmount(view: MoneyAccountView, row: EditableMoneyRow, amountMinor: number) {
  const { account, credit, additions, payments } = view
  if (row.kind !== 'addition' && row.amountLock) throw new Error('This amount is fixed by a linked document.')
  const opening = row.kind === 'opening' ? amountMinor : account.originalAmountMinor
  const updatedAdditions = additions.map((entry) => entry.id === row.id && row.kind === 'addition'
    ? { ...entry, amountMinor } : entry)
  const updatedPayments = payments.filter(({ status }) => status === 'confirmed').map((entry) =>
    entry.id === row.id && row.kind === 'payment' ? { ...entry, amountMinor } : entry)
  if (addedAmount(opening, updatedAdditions) > maxMoneyMinor) throw new Error('The total is too large.')
  validateMoneyTimeline({ recordDate: account.recordDate, originalAmountMinor: documentPaymentLimit(opening, credit) },
    updatedAdditions, updatedPayments)
  if (account.kind === 'supplierCredit') {
    allocateSupplierPayments({ ...account, originalAmountMinor: opening }, updatedAdditions, updatedPayments)
  }
}

export async function updateMoneyEntry(input: MoneyEntryEdit) {
  const { kind, accountId, id, expectedUpdatedAt, amountMinor, description } = moneyEntryEditSchema.parse(input)
  return cashTransaction(async (req) => {
    const record = await getMoneyRecord(accountId, req)
    const row = record?.rows.find((entry) => entry.kind === kind && entry.id === id)
    if (!record || !row || row.kind === 'credit') throw new Error('Choose a valid entry on this record.')
    const { account } = record.view
    if (account.status !== 'confirmed' || isVoidedMoneyRow(row, account.status)) {
      throw new Error('A voided entry cannot be edited.')
    }
    const current = moneyEntryDetails(row, account)
    if ((input.registerMinor != null || input.affectsProfit != null) && (row.kind !== 'payment' || account.direction !== 'weOwe')) {
      throw new Error('Choose an outgoing payment.')
    }
    const cashChanged = row.kind === 'payment' && (input.registerMinor != null
      ? input.registerMinor !== row.payment.registerMinor || !!row.payment.excludeFromCash
      : input.countInMoneyOut !== undefined && input.countInMoneyOut === Boolean(row.payment.excludeFromCash))
    const amountChanged = amountMinor !== current.amountMinor
    const profitChanged = row.kind === 'payment' && input.affectsProfit != null &&
      input.affectsProfit !== Boolean(row.payment.affectsProfit)
    if (row.kind === 'addition' && !row.addition.stockPurchase && !description) throw new Error('Enter a description.')
    if (amountChanged && ((row.kind === 'opening' && account.stockPurchase) || (row.kind === 'addition' && row.addition.stockPurchase))) {
      throw new Error('Edit the amount on the purchase page.')
    }
    if (!amountChanged && !cashChanged && !profitChanged && description === current.description) return
    if (current.updatedAt !== expectedUpdatedAt) throw new Error('This entry changed. Refresh and open it again.')
    if (amountChanged) validateAmount(record.view, row, amountMinor)

    if (row.kind === 'payment') {
      if ((cashChanged || profitChanged) && (account.direction !== 'weOwe' || row.amountLock === 'expense')) {
        throw new Error('Only unlinked outgoing payments can change money out.')
      }
      if (cashChanged && row.payment.paymentGroupId && input.registerMinor == null) {
        const { docs } = await req.payload.find({
          collection: 'money-payments', req, depth: 0, pagination: false,
          where: { paymentGroupId: { equals: row.payment.paymentGroupId }, status: { equals: 'confirmed' } },
        })
        for (const payment of docs) {
          if (payment.id !== id) await req.payload.update({
            collection: 'money-payments', id: payment.id, req, depth: 0, data: { excludeFromCash: !input.countInMoneyOut },
          })
        }
      }
      const affectsProfit = row.amountLock !== 'expense' && (input.affectsProfit ?? row.payment.affectsProfit)
      const eligible = affectsProfit ? eligibleExpense(account, record.view.additions, record.view.payments,
        { ...row.payment, amountMinor }) : 0
      if (affectsProfit && !eligible) throw new Error('This payment cannot be treated as an expense.')
      await saveMoneyPaymentCorrection(req, account, row.payment, amountMinor, description || null,
        input.countInMoneyOut, input.registerMinor, account.direction === 'weOwe' && row.amountLock !== 'expense' ? eligible : undefined)
      return
    }
    if (row.kind === 'addition') {
      const purchase = row.addition.stockPurchase
      const text = description || (typeof purchase === 'object' ? purchase?.number : undefined)
      await req.payload.update({ collection: 'money-additions', id, req, depth: 0, data: { amountMinor, description: text } })
      if (amountChanged && row.addition.cashAccount) {
        await postMoneyAdvance(req, account, id, row.date, amountMinor, row.addition.cashAccount)
      }
      return
    }
    await req.payload.update({ collection: 'money-accounts', id, req, depth: 0,
      data: { note: description || null, ...(amountChanged && { originalAmountMinor: amountMinor }) } })
    if (amountChanged && account.openingCashAccount) {
      await postMoneyAdvance(req, account, id, row.date, amountMinor, account.openingCashAccount)
    }
  })
}
