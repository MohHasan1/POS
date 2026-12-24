import config from '@payload-config'
import { getPayload } from 'payload'

import { toMarketDateInput } from '@/lib/calendar'
import { getDocumentMarket } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import { moneyBalance } from '@/lib/money-ledger'
import type { MoneyAccountView, MoneyLedgerRow } from '@/lib/money-types'
import type { InvoiceCreditNote } from '@/payload-types'

import { applyCreditNote, creditBalances, findCreditsForInvoices, invoiceCreditBalance } from './invoice-credit-balances'
import { buildMoneyAccountViews } from './money'
import { getRecordAdditions } from './money-additions'

export function buildMoneyLedgerRows(view: MoneyAccountView, notes: InvoiceCreditNote[]): MoneyLedgerRow[] {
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
    balanceMinor: balance, voidReason: isVoided ? account.voidReason : undefined,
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
      rows.push({ kind: 'payment', id, date, payment, balanceMinor: balance, voidReason: payment.voidReason })
    } else {
      const { addition } = event
      if (addition.status === 'confirmed') totalAdded += addition.amountMinor
      balance = moneyBalance(totalAdded, paid, credit)
      rows.push({ kind: 'addition', id, date, addition, balanceMinor: balance, voidReason: addition.voidReason })
    }
  }
  return rows
}

export async function getMoneyRecord(id: string) {
  const payload = await getPayload({ config })
  const account = await payload.findByID({ collection: 'money-accounts', id, depth: 1, disableErrors: true })
  if (!account) return null
  const invoiceId = moneyRelationId(account.invoice)
  const [payments, additions, notes] = await Promise.all([
    payload.find({ collection: 'money-payments', depth: 0, pagination: false, where: { account: { equals: id } } }),
    getRecordAdditions(payload, account),
    findCreditsForInvoices(payload, invoiceId ? [invoiceId] : []),
  ])
  const [view] = buildMoneyAccountViews([account], payments.docs, new Date(), notes, additions)
  return { view, rows: buildMoneyLedgerRows(view, notes), market: getDocumentMarket(account) }
}
