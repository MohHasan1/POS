import config from '@payload-config'
import { getPayload, type PayloadRequest } from 'payload'

import { toMarketDateInput } from '@/lib/calendar'
import { getDocumentMarket } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import { moneyBalance, openingAmountLock } from '@/lib/money-ledger'
import type { MoneyAccountView, MoneyLedgerRow } from '@/lib/money-types'
import type { InvoiceCreditNote } from '@/payload-types'

import { applyCreditNote, creditBalances, findCreditsForInvoices, invoiceCreditBalance } from './invoice-credit-balances'
import { buildMoneyAccountViews } from './money'

export function buildMoneyLedgerRows(view: MoneyAccountView, notes: InvoiceCreditNote[], expensePayments = new Set<string>()): MoneyLedgerRow[] {
  const { account, additions, payments } = view
  const market = getDocumentMarket(account)
  const invoiceId = moneyRelationId(account.invoice)
  const isVoided = account.status === 'voided'
  const events = [
    ...additions.map((addition) => ({
      kind: 'addition' as const, id: addition.id, date: addition.entryDate, createdAt: addition.createdAt, addition,
    })),
    ...payments.map((payment) => ({
      kind: 'payment' as const, id: payment.id, date: payment.paymentDate, createdAt: payment.createdAt, payment,
    })),
    ...notes.map((note) => ({
      kind: 'credit' as const, id: note.id, date: note.issuedAt, createdAt: note.createdAt, note,
    })),
  ].map((event) => ({ ...event, day: toMarketDateInput(event.date, market) }))
  events.sort((a, b) => {
    return a.day.localeCompare(b.day) || Number(b.kind === 'addition') - Number(a.kind === 'addition') ||
      a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  })
  let totalAdded = isVoided ? 0 : account.originalAmountMinor
  let paid = 0
  let balance = totalAdded
  const applied = creditBalances([])
  let credit = invoiceCreditBalance(invoiceId, applied)
  const rows: MoneyLedgerRow[] = [{
    kind: 'opening', id: account.id, date: account.recordDate, amountMinor: account.originalAmountMinor,
    balanceMinor: balance, amountLock: openingAmountLock(account), voidReason: isVoided ? account.voidReason : undefined,
  }]
  for (const event of events) {
    const { id, date } = event
    if (event.kind === 'credit') {
      applyCreditNote(applied, event.note)
      credit = invoiceCreditBalance(invoiceId, applied)
      const next = moneyBalance(totalAdded, paid, credit)
      rows.push({ kind: 'credit', id, date, number: event.note.number, adjustmentMinor: next - balance, balanceMinor: next })
      balance = next
    } else if (event.kind === 'payment') {
      const { payment } = event
      if (payment.status === 'confirmed') paid += payment.amountMinor
      balance = moneyBalance(totalAdded, paid, credit)
      const amountLock = view.credit ? 'credit' : expensePayments.has(id) ? 'expense' : undefined
      rows.push({ kind: 'payment', id, date, payment, amountLock, balanceMinor: balance, voidReason: payment.voidReason })
    } else {
      const { addition } = event
      if (addition.status === 'confirmed') totalAdded += addition.amountMinor
      balance = moneyBalance(totalAdded, paid, credit)
      rows.push({ kind: 'addition', id, date, addition, balanceMinor: balance, voidReason: addition.voidReason })
    }
  }
  return rows
}

export async function getMoneyRecord(id: string, req?: Partial<PayloadRequest>) {
  const payload = req?.payload ?? await getPayload({ config })
  const account = await payload.findByID({ collection: 'money-accounts', id, req, depth: 1, disableErrors: true })
  if (!account) return null
  const invoiceId = moneyRelationId(account.invoice)
  const [payments, { docs: additions }, notes] = await Promise.all([
    payload.find({ collection: 'money-payments', req, depth: 0, pagination: false, where: { account: { equals: id } } }),
    payload.find({ collection: 'money-additions', req, depth: 1, pagination: false, where: { account: { equals: id } },
      populate: { 'stock-purchases': { number: true }, 'money-accounts': { recordNumber: true } } }),
    findCreditsForInvoices(payload, invoiceId ? [invoiceId] : [], req),
  ])
  const [view] = buildMoneyAccountViews([account], payments.docs, new Date(), notes, additions)
  const expensePayments = new Set<string>()
  if (account.direction === 'weOwe' && payments.docs.length) {
    const { docs } = await payload.find({
      collection: 'expenses', req, depth: 0, pagination: false, select: { cashPayment: true },
      where: { 'cashPayment.account': { equals: id } },
    })
    for (const expense of docs) {
      const paymentId = moneyRelationId(expense.cashPayment)
      if (paymentId) expensePayments.add(paymentId)
    }
  }
  return { view, rows: buildMoneyLedgerRows(view, notes, expensePayments), market: getDocumentMarket(account) }
}
