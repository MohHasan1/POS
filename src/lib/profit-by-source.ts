import type { Expense, InvoiceCreditNote, MoneyAccount, MoneyPayment } from '@/payload-types'

import type { CashBalances } from './cash'
import { cashAccountForPayment } from './cash'
import { proratedMinor, readCreditFunding } from './invoice-credit'
import { moneyRelationId } from './money-accounts'
import { documentPayments } from './money-ledger'
import { paymentFunding } from './payment-funding'

export type ProfitBySource = CashBalances & { otherMinor: number }
export type SaleFunding = CashBalances & { totalMinor: number }
type Sale = {
  id: string
  originalInvoiceId?: string
  totalMinor: number
  cashAccount?: 'cash' | 'bank' | null
  bankPending?: boolean | null
}

export function saleFunding(
  sales: Sale[], accounts: MoneyAccount[], payments: MoneyPayment[], notes: InvoiceCreditNote[],
  receipts: ReadonlyMap<string, CashBalances>, cutoff: string,
) {
  const result = new Map<string, SaleFunding>()
  const linked = new Map<string, MoneyAccount>()
  const received = new Map<string, MoneyPayment[]>()
  const replacements = new Map<string, ReturnType<typeof readCreditFunding>>()
  for (const account of accounts) {
    const id = moneyRelationId(account.invoice)
    if (id && account.status === 'confirmed') linked.set(id, account)
  }
  for (const payment of payments) {
    const id = moneyRelationId(payment.account)
    if (!id || payment.direction !== 'owedToUs' || payment.status !== 'confirmed' || payment.paymentDate >= cutoff) continue
    const group = received.get(id) ?? []
    group.push(payment)
    received.set(id, group)
  }
  for (const note of notes) {
    const id = moneyRelationId(note.replacement)
    if (id && note.issuedAt < cutoff) replacements.set(id, readCreditFunding(note))
  }
  for (const sale of sales) {
    if (sale.originalInvoiceId) continue
    const account = linked.get(sale.id)
    const replacement = replacements.get(sale.id)
    const totalMinor = account?.originalAmountMinor ?? sale.totalMinor - (replacement?.replacementExcludedVatMinor ?? 0)
    const funding = { cashMinor: 0, bankMinor: 0, totalMinor }
    const carried = replacement?.carried
    if (carried) {
      funding.cashMinor += carried.cashMinor
      funding.bankMinor += carried.bankMinor
    }
    if (account) {
      const remaining = Math.max(0, totalMinor - funding.cashMinor - funding.bankMinor)
      for (const payment of documentPayments(received.get(account.id) ?? [], remaining)) {
        const method = cashAccountForPayment(payment.paymentMethod)
        if (method === 'cash') funding.cashMinor += payment.amountMinor
        if (method === 'bank') funding.bankMinor += payment.amountMinor
      }
    } else {
      const posted = receipts.get(sale.id)
      if (posted) {
        funding.cashMinor += posted.cashMinor
        funding.bankMinor += posted.bankMinor
      } else if (!sale.bankPending && sale.cashAccount) {
        const remaining = totalMinor - funding.cashMinor - funding.bankMinor
        if (sale.cashAccount === 'cash') funding.cashMinor += remaining
        else funding.bankMinor += remaining
      }
    }
    funding.cashMinor = Math.max(0, Math.min(totalMinor, funding.cashMinor))
    funding.bankMinor = Math.max(0, Math.min(totalMinor - funding.cashMinor, funding.bankMinor))
    result.set(sale.id, funding)
  }
  return result
}

// Allocate the signed net contribution once to avoid a rounding difference
// between the two payment methods and the overall profit.
export function addProfit(target: ProfitBySource, amount: number, source?: SaleFunding) {
  if (!source?.totalMinor) {
    target.otherMinor += amount
    return
  }
  const share = (portion: number) => Math.sign(amount) * proratedMinor(Math.abs(amount), portion, source.totalMinor)
  const cash = share(source.cashMinor)
  const paid = share(source.cashMinor + source.bankMinor)
  target.cashMinor += cash
  target.bankMinor += paid - cash
  target.otherMinor += amount - paid
}

export function expenseFunding(expense: Expense, cutoff: string): SaleFunding | undefined {
  if (expense.paymentStatus !== 'paid' || expense.excludeFromCash || (expense.paidAt ?? expense.billDate) >= cutoff) return
  const { register, bank } = paymentFunding(expense.totalMinor, expense.paymentMethod, expense.registerMinor)
  return { cashMinor: register, bankMinor: bank, totalMinor: expense.totalMinor }
}
