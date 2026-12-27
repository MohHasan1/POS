import {
  addedAmount, documentPaymentLimit, isVoidedMoneyRow, maxMoneyMinor, moneyEntryDetails, validateMoneyTimeline,
} from '@/lib/money-ledger'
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
    const amountChanged = amountMinor !== current.amountMinor
    if (!amountChanged && description === current.description) return
    if (current.updatedAt !== expectedUpdatedAt) throw new Error('This entry changed. Refresh and open it again.')
    if (amountChanged) validateAmount(record.view, row, amountMinor)

    if (row.kind === 'payment') {
      await saveMoneyPaymentCorrection(req, account, row.payment, amountMinor, description || null)
      return
    }
    if (row.kind === 'addition') {
      await req.payload.update({ collection: 'money-additions', id, req, depth: 0, data: { amountMinor, description } })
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
