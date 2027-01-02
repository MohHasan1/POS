import { emptyMoneyOut } from '@/lib/money-out'
import { distributeRegister } from '@/lib/payment-funding'
import type { CashBalances } from '@/lib/cash'
import { invoiceCollectionAmount } from '@/lib/money-accounts'
import type { CashLedger, Invoice } from '@/payload-types'

import type { CashRequest } from './cash-postings'

export type CashOpeningBalance = Pick<CashLedger, 'effectiveAt' | 'cashMinor' | 'bankMinor'>
export type PaymentSource = (
  | { kind: 'salesReceived'; invoiceId: string; collectionAmountMinor: number }
  | { kind: 'expensesPaid' | 'moneyPaidToPeople' | 'stockPurchasesPaid' }
) & {
  extraMinor?: number
  affectsProfit?: boolean
  profitExpenseMinor?: number
  method?: 'cash' | 'bank' | 'other'
  recordId?: string
  recordNumber?: string
  purchaseId?: string
  expenseName?: string
  category?: string
  note?: string
}
type InvoiceVat = Pick<Invoice, 'totalMinor' | 'vatMinor'>

const accounts = ['cashMinor', 'bankMinor'] as const
const legacyCountKinds = new Set(['outflow', 'transfer', 'reconcile', 'ownerPickup'])

export function usesRecordedBalance(row: CashLedger) {
  return legacyCountKinds.has(row.kind) && !row.source?.includes(':net:') &&
    !row.source?.startsWith('stockPurchase:') && !row.source?.startsWith('moneyAdvance:')
}

export function groupCashMovements(rows: CashLedger[]) {
  const groups = new Map<string, { amounts: CashBalances; outsideMinor: number; row: CashLedger; entries: CashLedger[] }>()
  for (const row of rows) {
    const key = row.source ? row.source + ':' + row.effectiveAt : row.id
    const group = groups.get(key) ?? { amounts: { cashMinor: 0, bankMinor: 0 }, outsideMinor: 0, row, entries: [] }
    group.amounts.cashMinor += row.cashMinor
    group.amounts.bankMinor += row.bankMinor
    group.outsideMinor += row.outsideMinor ?? 0
    group.entries.push(row)
    groups.set(key, group)
  }
  return [...groups.values()]
}

export function cashShiftTimes(rows: CashLedger[], dayStart: string, handoverAt: string | null) {
  const assignments = new Map<string, string>()
  if (handoverAt) {
    const morning = new Date(Date.parse(handoverAt) - 1).toISOString()
    for (const { entries } of groupCashMovements(rows.filter(({ effectiveAt }) => effectiveAt >= dayStart))) {
      // The active posting sets the shift for its entire group, including amount corrections.
      const posting = entries.find(({ activeSource }) => activeSource) ?? entries.find(({ shiftOverride }) => shiftOverride)
      if (!posting?.shiftOverride) continue
      for (const { id } of entries) assignments.set(id, posting.shiftOverride === 'morning' ? morning : handoverAt)
    }
  }
  return (row: CashLedger) => assignments.get(row.id) ?? row.effectiveAt
}

function vatOnReceipts(grossMinor: number, invoice: InvoiceVat) {
  if (!grossMinor || !invoice.vatMinor || invoice.totalMinor <= 0) return 0
  const gross = BigInt(Math.abs(grossMinor))
  const total = BigInt(invoice.totalMinor)
  return Math.sign(grossMinor) * Number((gross * BigInt(invoice.vatMinor) + total / 2n) / total)
}

export function receiptInvoiceId(source: string | null | undefined, payments: ReadonlyMap<string, PaymentSource>) {
  if (!source) return
  if (source.startsWith('sale:')) return source.slice('sale:'.length)
  const payment = payments.get(source)
  return payment?.kind === 'salesReceived' ? payment.invoiceId : undefined
}

export async function cashLedgerExcludingSalesVat(
  payload: CashRequest['payload'],
  rows: CashLedger[],
  payments: ReadonlyMap<string, PaymentSource>,
  openingAt: (time: string) => CashOpeningBalance | null,
  req?: CashRequest,
) {
  const ids = [...new Set(rows.flatMap(({ source }) => receiptInvoiceId(source, payments) ?? []))]
  const invoices = new Map<string, InvoiceVat>()
  for (let offset = 0; offset < ids.length; offset += 200) {
    const { docs } = await payload.find({
      collection: 'invoices', req, depth: 0, pagination: false,
      select: { totalMinor: true, vatMinor: true },
      where: { id: { in: ids.slice(offset, offset + 200) } },
    })
    for (const invoice of docs) invoices.set(invoice.id, invoice)
  }

  const paidByInvoice = new Map<string, number>()
  const result = new Map<string, CashLedger>()
  const chronological = [...rows].sort((a, b) => a.effectiveAt.localeCompare(b.effectiveAt) ||
    a.createdAt.localeCompare(b.createdAt) ||
    Number(a.kind === 'ownerPickup') - Number(b.kind === 'ownerPickup') || a.id.localeCompare(b.id))
  const movements = groupCashMovements(chronological)
  const lastLegacy = chronological.reduce<string | undefined>(
    (latest, row) => usesRecordedBalance(row) ? row.effectiveAt : latest, undefined,
  )
  let start: string | undefined
  let current: CashBalances = { cashMinor: 0, bankMinor: 0 }
  let reserve: CashBalances = { cashMinor: 0, bankMinor: 0 }
  for (const { row, amounts, entries } of movements) {
    const opening = lastLegacy && row.effectiveAt <= lastLegacy ? openingAt(row.effectiveAt) : null
    if (opening && opening.effectiveAt !== start) {
      start = opening.effectiveAt
      current = { cashMinor: opening.cashMinor, bankMinor: opening.bankMinor }
      reserve = { cashMinor: 0, bankMinor: 0 }
    }
    const invoiceId = receiptInvoiceId(row.source, payments)
    const invoice = invoiceId ? invoices.get(invoiceId) : undefined
    const payment = row.source ? payments.get(row.source) : undefined
    const extra = payment?.extraMinor ?? 0
    const explicitVat = entries.some((entry) => entry.cashVatMinor != null || entry.bankVatMinor != null)
    if (explicitVat) {
      for (const entry of entries) {
        const adjusted = { ...entry }
        for (const account of accounts) {
          const vat = (account === 'cashMinor' ? entry.cashVatMinor : entry.bankVatMinor) ?? 0
          adjusted[account] -= vat
          if (opening) {
            current[account] += adjusted[account]
            reserve[account] = Math.max(0, reserve[account] + vat)
          }
        }
        result.set(entry.id, adjusted)
      }
      if (invoiceId && invoice) {
        paidByInvoice.set(invoiceId, (paidByInvoice.get(invoiceId) ?? 0) + amounts.cashMinor + amounts.bankMinor - extra)
      }
      continue
    }
    const alreadyExcludesVat = invoice && payment?.kind === 'salesReceived' &&
      payment.collectionAmountMinor === invoiceCollectionAmount(invoice, true)
    if (alreadyExcludesVat) {
      if (opening) addBalances(current, amounts)
      continue
    }
    if (invoiceId && invoice) {
      let paid = paidByInvoice.get(invoiceId) ?? 0
      const net = { cashMinor: 0, bankMinor: 0 }
      const adjustedEntries = entries.map((entry) => ({ ...entry }))
      // Keep a receipt and its reversals together on each account so a method correction
      // cannot move a rounding cent when ledger entries share the same timestamp.
      for (const account of accounts) {
        for (const adjusted of adjustedEntries) {
          const amount = adjusted[account]
          const next = paid + Math.sign(amount) * Math.max(0, Math.abs(amount) - extra)
          adjusted[account] -= vatOnReceipts(next, invoice) - vatOnReceipts(paid, invoice)
          paid = next
          net[account] += adjusted[account]
        }
      }
      for (const adjusted of adjustedEntries) result.set(adjusted.id, adjusted)
      paidByInvoice.set(invoiceId, paid)
      if (opening) {
        for (const account of accounts) {
          current[account] += net[account]
          reserve[account] = Math.max(0, reserve[account] + amounts[account] - net[account])
        }
      }
      continue
    }

    if (!opening) continue
    let adjusted = amounts
    // Older counts and withdrawals used physical balances. Remove any sales VAT they took out.
    if (usesRecordedBalance(row)) {
      adjusted = { ...amounts }
      for (const account of accounts) {
        const used = Math.min(reserve[account], Math.max(0, -amounts[account] - Math.max(0, current[account])))
        adjusted[account] += used
        reserve[account] -= used
        if (row.kind === 'transfer' && used) {
          const to = account === 'cashMinor' ? 'bankMinor' : 'cashMinor'
          adjusted[to] -= used
          reserve[to] += used
        }
      }
      result.set(row.id, { ...row, ...adjusted })
    }
    for (const account of accounts) current[account] += adjusted[account]
  }

  return rows.map((row) => result.get(row.id) ?? row)
}

export function addBalances(target: CashBalances, amounts: CashBalances) {
  target.cashMinor += amounts.cashMinor
  target.bankMinor += amounts.bankMinor
}

type ActivityKind = 'salesReceived' | 'expensesPaid' | 'payrollPaid' | 'moneyPaidToPeople' | 'stockPurchasesPaid' | 'otherIn' | 'otherOut' | 'ownerPickup' | 'transfers' | 'adjustments' | 'refundsPaid' | 'salesPaymentAdjustments'
type PeriodCash = { history: CashLedger[]; net: CashBalances; moneyIn: CashBalances; moneyOut: CashBalances; moneyAdded: CashBalances }

// A payment contributes to each breakdown once. Only the register and bank
// shares are posted to business balances. Refunds use the actual amount returned.
export function summarizeMoneyOut(rows: CashLedger[], paymentSources: ReadonlyMap<string, PaymentSource>) {
  const result = emptyMoneyOut()
  for (const { amounts, outsideMinor, row } of groupCashMovements(rows)) {
    const source = row.source ?? ''
    const kind = source.split(':', 1)[0] || row.kind
    const payment = paymentSources.get(source)
    const cash = Math.max(0, -amounts.cashMinor)
    const bank = Math.max(0, -amounts.bankMinor)
    const outside = Math.max(0, -outsideMinor)
    const amount = cash + bank + outside
    if (!amount) continue
    if (kind === 'transfer') {
      result.cashToBankMinor += cash
      result.bankToCashMinor += bank
      continue
    }
    if (kind === 'ownerPickup' && !row.personalWithdrawal) {
      result.heldByOwnerMinor += amount
      continue
    }
    if (['reconcile', 'correction', 'opening', 'creditVat', 'refundVat'].includes(kind)) continue
    result.registerMinor += cash
    result.bankMinor += bank
    result.outsideMinor += outside
    switch (payment?.kind ?? kind) {
      case 'expense':
      case 'expensesPaid':
        if (payment?.affectsProfit === false) result.otherExpensesMinor += amount
        else result.profitExpensesMinor += amount
        break
      case 'payment':
      case 'moneyPaidToPeople':
      case 'moneyAdvance': result.recordPaymentsMinor += amount; break
      case 'stockPurchase':
      case 'stockPurchasesPaid':
        result.purchasesMinor += amount - (payment?.extraMinor ?? 0)
        result.recordPaymentsMinor += payment?.extraMinor ?? 0
        break
      case 'payroll': result.payrollMinor += amount; break
      case 'refund': result.refundsMinor += amount; break
      case 'ownerPickup': result.withdrawalsMinor += amount; break
      default: result.otherMinor += amount
    }
  }
  result.otherFundsMinor = result.bankMinor + result.outsideMinor
  result.totalMinor = result.registerMinor + result.otherFundsMinor
  return result
}

export function summarizeCashActivity(rows: CashLedger[], paymentSources = new Map<string, PaymentSource>()) {
  const activity: PeriodCash = {
    history: rows, net: { cashMinor: 0, bankMinor: 0 },
    moneyIn: { cashMinor: 0, bankMinor: 0 }, moneyOut: { cashMinor: 0, bankMinor: 0 },
    moneyAdded: { cashMinor: 0, bankMinor: 0 },
  }
  const breakdown: Record<ActivityKind, CashBalances> = {
    salesReceived: { cashMinor: 0, bankMinor: 0 }, expensesPaid: { cashMinor: 0, bankMinor: 0 },
    payrollPaid: { cashMinor: 0, bankMinor: 0 }, moneyPaidToPeople: { cashMinor: 0, bankMinor: 0 },
    stockPurchasesPaid: { cashMinor: 0, bankMinor: 0 }, refundsPaid: { cashMinor: 0, bankMinor: 0 },
    otherIn: { cashMinor: 0, bankMinor: 0 },
    otherOut: { cashMinor: 0, bankMinor: 0 }, transfers: { cashMinor: 0, bankMinor: 0 },
    ownerPickup: { cashMinor: 0, bankMinor: 0 },
    adjustments: { cashMinor: 0, bankMinor: 0 },
    salesPaymentAdjustments: { cashMinor: 0, bankMinor: 0 },
  }
  for (const { amounts, row, outsideMinor } of groupCashMovements(rows)) {
    addBalances(activity.net, amounts)
    const { cashMinor, bankMinor } = amounts
    activity.moneyIn.cashMinor += Math.max(0, cashMinor)
    activity.moneyIn.bankMinor += Math.max(0, bankMinor)
    activity.moneyOut.cashMinor += Math.max(0, -cashMinor)
    activity.moneyOut.bankMinor += Math.max(0, -bankMinor)
    const kind = row.source?.split(':', 1)[0] ?? row.kind
    if (kind === 'income') addBalances(activity.moneyAdded, amounts)
    const payment = kind === 'payment' ? paymentSources.get(row.source ?? '') : undefined
    const subject = payment?.kind
    if (payment?.extraMinor && (cashMinor || bankMinor || outsideMinor)) {
      // A single receipt or payout can cover both the document and an added balance.
      const account = cashMinor ? 'cashMinor' : 'bankMinor'
      const extra = subject === 'salesReceived' ? payment.extraMinor
        : -distributeRegister([-(cashMinor + bankMinor + outsideMinor) - payment.extraMinor, payment.extraMinor],
          -(cashMinor + bankMinor))[1]
      amounts[account] -= extra
      breakdown[subject === 'salesReceived' ? 'otherIn' : 'moneyPaidToPeople'][account] += extra
    }
    switch (subject ?? kind) {
      case 'creditVat':
      case 'refundVat': addBalances(breakdown.salesPaymentAdjustments, amounts); break
      case 'refund': addBalances(breakdown.refundsPaid, amounts); break
      case 'sale':
      case 'salesReceived': addBalances(breakdown.salesReceived, amounts); break
      case 'expense':
      case 'expensesPaid': addBalances(breakdown.expensesPaid, amounts); break
      case 'payroll': addBalances(breakdown.payrollPaid, amounts); break
      case 'moneyPaidToPeople': addBalances(breakdown.moneyPaidToPeople, amounts); break
      case 'stockPurchase':
      case 'stockPurchasesPaid': addBalances(breakdown.stockPurchasesPaid, amounts); break
      case 'ownerPickup': addBalances(breakdown.ownerPickup, amounts); break
      case 'transfer': addBalances(breakdown.transfers, amounts); break
      case 'reconcile':
      case 'correction': addBalances(breakdown.adjustments, amounts); break
      default:
        breakdown.otherIn.cashMinor += Math.max(0, cashMinor)
        breakdown.otherIn.bankMinor += Math.max(0, bankMinor)
        breakdown.otherOut.cashMinor += Math.min(0, cashMinor)
        breakdown.otherOut.bankMinor += Math.min(0, bankMinor)
    }
  }

  return { ...activity, breakdown }
}
