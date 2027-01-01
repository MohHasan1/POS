import { z } from 'zod'

import { cashSetAsideFromEvening } from './cash-for-tomorrow'
import { cashWorkShifts } from './cash-shifts'

export const cashAccountSchema = z.enum(['cash', 'bank'])
export type CashAccount = z.infer<typeof cashAccountSchema>

export const salePaymentCorrectionSchema = z.object({
  invoiceId: z.uuid(),
  receiptId: z.string().min(1).max(160),
  account: cashAccountSchema,
})

export type SalePaymentCorrectionInput = z.infer<typeof salePaymentCorrectionSchema>

export const cashKinds = [
  'opening', 'sale', 'payment', 'expense', 'payroll', 'income', 'outflow', 'transfer',
  'reconcile', 'correction', 'ownerPickup', 'refund',
] as const

export const cashAmountSchema = z.number().int().min(-99_999_999_999).max(99_999_999_999)
export const cashWorkShiftSchema = z.enum(cashWorkShifts)
const movementDetails = {
  id: z.uuid(),
  date: z.iso.date(),
  note: z.string().trim().max(500),
  shift: cashWorkShiftSchema.optional(),
}

const singleAccountMovementSchema = z.discriminatedUnion('kind', [
  z.object({
    ...movementDetails,
    kind: z.enum(['income', 'outflow', 'transfer']),
    account: cashAccountSchema,
    amountMinor: cashAmountSchema.positive(),
  }),
  z.object({
    ...movementDetails,
    kind: z.literal('reconcile'),
    account: cashAccountSchema,
    amountMinor: cashAmountSchema,
  }).refine(({ account, amountMinor }) => account === 'bank' || amountMinor >= 0),
])

const combinedMovementSchema = z.discriminatedUnion('kind', [
  z.object({
    ...movementDetails,
    kind: z.enum(['income', 'outflow']),
    cashMinor: cashAmountSchema.nonnegative().optional(),
    bankMinor: cashAmountSchema.nonnegative().optional(),
  }).refine(({ cashMinor, bankMinor }) => (cashMinor ?? 0) > 0 || (bankMinor ?? 0) > 0),
  z.object({
    ...movementDetails,
    kind: z.literal('reconcile'),
    cashMinor: cashAmountSchema.nonnegative().optional(),
    bankMinor: cashAmountSchema.optional(),
  }).refine(({ cashMinor, bankMinor }) => cashMinor !== undefined || bankMinor !== undefined),
])

export const cashMovementSchema = z.union([singleAccountMovementSchema, combinedMovementSchema])
export type CashMovementInput = z.infer<typeof cashMovementSchema>

export const cashMovementShiftSchema = z.object({
  movementId: z.string().min(1).max(160),
  shift: cashWorkShiftSchema,
})
export type CashMovementShiftInput = z.infer<typeof cashMovementShiftSchema>

export type CashBalances = { cashMinor: number; bankMinor: number }

export type CashMovementPreview = {
  available: CashBalances | null
  eveningOnly?: CashBalances
  closingReserve?: { change: number; confirmed: CashBalances }
}

export function projectCashMovement(preview: CashMovementPreview, changes: CashBalances) {
  const { available, eveningOnly, closingReserve } = preview
  const balances = available && {
    cashMinor: available.cashMinor + changes.cashMinor,
    bankMinor: available.bankMinor + changes.bankMinor,
  }
  const evening = eveningOnly && {
    cashMinor: eveningOnly.cashMinor + changes.cashMinor,
    bankMinor: eveningOnly.bankMinor + changes.bankMinor,
  }
  // A movement that changes the closing balance makes the saved count pending review.
  if (evening && balances && closingReserve && balances.cashMinor === closingReserve.confirmed.cashMinor &&
      balances.bankMinor === closingReserve.confirmed.bankMinor) {
    evening.cashMinor -= cashSetAsideFromEvening(closingReserve.change, evening.cashMinor)
  }
  return { balances, evening }
}

type CashPaymentBreakdown = {
  expensesPaid: CashBalances
  payrollPaid: CashBalances
  moneyPaidToPeople: CashBalances
  stockPurchasesPaid: CashBalances
  refundsPaid?: CashBalances
}

export function cashPaymentTotals({ expensesPaid, payrollPaid, moneyPaidToPeople, stockPurchasesPaid, refundsPaid }: CashPaymentBreakdown,
  account?: keyof CashBalances) {
  const paid = (amount: CashBalances) => account ? 0 - amount[account] : 0 - amount.cashMinor - amount.bankMinor
  const expensesMinor = paid(expensesPaid)
  const payrollMinor = paid(payrollPaid)
  const peopleMinor = paid(moneyPaidToPeople)
  const stockMinor = paid(stockPurchasesPaid)
  const refundsMinor = refundsPaid ? paid(refundsPaid) : 0
  return { expensesMinor, payrollMinor, peopleMinor, stockMinor, refundsMinor, totalMinor: expensesMinor + payrollMinor + peopleMinor + stockMinor + refundsMinor }
}

type SalesPaymentTotals = {
  salesMinor: number
  expensesMinor: number
  peopleMinor: number
  paidMinor: number
  refundsMinor?: number
  salesPaymentAdjustmentMinor?: number
  remainingMinor: number
}

export type SalesPaymentsByAccount = Record<'total' | 'cash' | 'bank', SalesPaymentTotals> & {
  moneyOut?: import('./money-out').MoneyOut
  register?: { opening: CashBalances; closing: CashBalances; moneyIn: CashBalances; moneyOut: CashBalances } | null
}

export function salesReceivedAfterRefunds({ salesMinor, refundsMinor = 0 }: Pick<SalesPaymentTotals, 'salesMinor' | 'refundsMinor'>) {
  return salesMinor - refundsMinor
}

export function summarizeSalesPayments(breakdown: CashPaymentBreakdown & {
  salesReceived: CashBalances
  salesPaymentAdjustments?: CashBalances
}): SalesPaymentsByAccount {
  function accountAmount(balances: CashBalances, account?: keyof CashBalances) {
    return account ? balances[account] : balances.cashMinor + balances.bankMinor
  }
  function totals(account?: keyof CashBalances): SalesPaymentTotals {
    const salesMinor = accountAmount(breakdown.salesReceived, account)
    const { expensesMinor, payrollMinor, stockMinor, peopleMinor, refundsMinor, totalMinor } = cashPaymentTotals(breakdown, account)
    const adjustment = breakdown.salesPaymentAdjustments ? accountAmount(breakdown.salesPaymentAdjustments, account) : 0
    return {
      salesMinor,
      expensesMinor: expensesMinor + payrollMinor + stockMinor,
      peopleMinor,
      paidMinor: totalMinor,
      ...(refundsMinor !== 0 && { refundsMinor }),
      ...(adjustment !== 0 && { salesPaymentAdjustmentMinor: adjustment }),
      remainingMinor: salesMinor - totalMinor + adjustment,
    }
  }

  return { total: totals(), cash: totals('cashMinor'), bank: totals('bankMinor') }
}

export type CashOpeningBasis = 'startOfDay' | 'countNow'
export type CashOpeningInput = CashBalances & { basis: CashOpeningBasis }

export const dailyCashOpeningSchema = z.object({
  date: z.iso.date(),
  cashMinor: cashAmountSchema.nonnegative(),
  bankMinor: cashAmountSchema,
})
export type DailyCashOpeningInput = z.infer<typeof dailyCashOpeningSchema>

const closingRevision = z.string().min(36).max(73)

export const cashClosingSchema = z.object({
  physicalCount: z.boolean().optional(),
  personalWithdrawal: z.boolean().optional(),
  requestId: z.uuid(),
  revision: closingRevision.optional(),
  businessDate: z.iso.date(),
  expectedCashMinor: z.int(),
  actualCashMinor: cashAmountSchema.nonnegative(),
  ownerPickupMinor: cashAmountSchema.nonnegative(),
  nextDayCashMinor: cashAmountSchema.nonnegative().optional(),
  expectedBankMinor: z.int().optional(),
  actualBankMinor: cashAmountSchema.optional(),
  bankPickupMinor: cashAmountSchema.nonnegative().optional(),
  note: z.string().trim().max(500),
}).refine(({ actualCashMinor, ownerPickupMinor, nextDayCashMinor, expectedBankMinor, actualBankMinor, bankPickupMinor }) =>
  ownerPickupMinor + (nextDayCashMinor ?? 0) <= actualCashMinor &&
  (expectedBankMinor === undefined) === (actualBankMinor === undefined) &&
  (bankPickupMinor ?? 0) <= Math.max(0, actualBankMinor ?? 0),
)

export type CashClosingInput = z.infer<typeof cashClosingSchema>

export const cashClosingReviewSchema = z.object({
  requestId: z.uuid(),
  revision: closingRevision,
  businessDate: z.iso.date(),
  expectedCashMinor: z.int(),
  expectedBankMinor: z.int(),
  actualCashMinor: cashAmountSchema.nonnegative(),
  actualBankMinor: cashAmountSchema,
  nextDayCashMinor: cashAmountSchema.nonnegative().optional(),
  note: z.string().trim().max(500),
}).refine(({ actualCashMinor, nextDayCashMinor }) => (nextDayCashMinor ?? 0) <= actualCashMinor)

export type CashClosingReviewInput = z.infer<typeof cashClosingReviewSchema>

export function cashAccountForPayment(method: string | null | undefined): CashAccount | undefined {
  if (method === 'cash') return 'cash'
  if (method === 'bank' || method === 'bank_transfer') return 'bank'
}

export function cashDeltas(account: CashAccount, amount: number): CashBalances {
  return account === 'cash' ? { cashMinor: amount, bankMinor: 0 } : { cashMinor: 0, bankMinor: amount }
}

export function cashMovementDeltas(input: CashMovementInput, current?: CashBalances | null): CashBalances {
  if (input.kind === 'transfer') {
    const cashMinor = input.account === 'cash' ? -input.amountMinor : input.amountMinor
    return { cashMinor, bankMinor: -cashMinor }
  }

  const { cashMinor, bankMinor } = 'account' in input ? {
    cashMinor: input.account === 'cash' ? input.amountMinor : undefined,
    bankMinor: input.account === 'bank' ? input.amountMinor : undefined,
  } : input
  if (input.kind === 'reconcile') {
    if (!current) throw new Error('Enter your starting balances first.')
    return {
      cashMinor: cashMinor === undefined ? 0 : cashMinor - current.cashMinor,
      bankMinor: bankMinor === undefined ? 0 : bankMinor - current.bankMinor,
    }
  }

  const sign = input.kind === 'outflow' ? -1 : 1
  return { cashMinor: cashMinor ? cashMinor * sign : 0, bankMinor: bankMinor ? bankMinor * sign : 0 }
}

export function cashMovementExceedsBalance(deltas: CashBalances, available: CashBalances) {
  return -deltas.cashMinor > Math.max(0, available.cashMinor) || -deltas.bankMinor > Math.max(0, available.bankMinor)
}
