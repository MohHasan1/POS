import { z } from 'zod'

import type { CashClosing, CashLedger } from '@/payload-types'
import type { CashReport } from '@/services/cash-report'

import type { BusinessReportFilter, BusinessReportPeriod, BusinessReportSummary } from './business-report-types'
import { cashPaymentTotals, type CashBalances } from './cash'
import { allocateCashForTomorrow } from './cash-for-tomorrow'
import type { CashShift, CashShiftSummary } from './cash-shifts'
import type { Dictionary } from './localization'
import type { MarketProfile } from './market'

export const cashSummaryPath = '/reports/cash'

const periodSchema = z.enum(['today', 'yesterday', 'month', 'previousMonth', 'year', 'previousYear', 'all', 'custom'])
const dateSchema = z.iso.date()

export function cashReportFilter(params: { period?: string; start?: string; end?: string }): BusinessReportFilter {
  const period = periodSchema.safeParse(params.period).data ?? 'today'
  return {
    period,
    startDate: period === 'custom' ? dateSchema.safeParse(params.start).data : undefined,
    endDate: period === 'custom' ? dateSchema.safeParse(params.end).data : undefined,
  }
}

export function cashReportParams(filter: BusinessReportFilter) {
  const params = new URLSearchParams({ period: filter.period })
  if (filter.period === 'custom') {
    if (filter.startDate) params.set('start', filter.startDate)
    if (filter.endDate) params.set('end', filter.endDate)
  }
  return params
}

export function cashSummaryHref(filter: BusinessReportFilter, { shift = 'total', page = 1 }: {
  shift?: CashShift
  page?: number
} = {}) {
  const params = cashReportParams(filter)
  if (shift !== 'total') params.set('shift', shift)
  if (page > 1) params.set('page', String(page))
  return `${cashSummaryPath}?${params}`
}

export function cashReportPeriodLabels(dictionary: Dictionary): Record<BusinessReportPeriod, string> {
  return {
    today: dictionary.today,
    yesterday: dictionary.yesterday,
    month: dictionary.thisMonth,
    previousMonth: dictionary.previousMonth,
    year: dictionary.thisYear,
    previousYear: dictionary.previousYear,
    all: dictionary.allTime,
    custom: dictionary.customRange,
  }
}

type Amounts = { cashMinor: number | null; bankMinor: number | null }
type CashLabels = Dictionary['cashSummary']

export function combinedAmount({ cashMinor, bankMinor }: Amounts) {
  return cashMinor === null || bankMinor === null ? null : cashMinor + bankMinor
}

function cashBeforeOwnerPickup(balance: CashBalances, pickup: CashBalances): CashBalances {
  return { cashMinor: balance.cashMinor - pickup.cashMinor, bankMinor: balance.bankMinor - pickup.bankMinor }
}

export function cashBusinessBalances({ opening, closing, openingOwnerPickup, ownerPickup }:
  Pick<CashShiftSummary, 'opening' | 'closing' | 'openingOwnerPickup' | 'ownerPickup'>
) {
  const pickup = {
    cashMinor: openingOwnerPickup.cashMinor + ownerPickup.cashMinor,
    bankMinor: openingOwnerPickup.bankMinor + ownerPickup.bankMinor,
  }
  return {
    pickup,
    opening: opening && cashBeforeOwnerPickup(opening, openingOwnerPickup),
    closing: closing && cashBeforeOwnerPickup(closing, pickup),
  }
}

export function cashReportBusinessBalances({ balances, activity, openingOwnerPickup }: CashReport) {
  const { opening, closing, pickup } = cashBusinessBalances({
    opening: balances?.carried ?? null,
    closing: balances?.closing ?? null,
    ownerPickup: (balances?.breakdown ?? activity.breakdown).ownerPickup,
    openingOwnerPickup,
  })
  return { opening, closing, pickup, total: closing ?? cashBeforeOwnerPickup(activity.net, pickup) }
}

export function cashBusinessMoneyOut({ moneyOut, ownerPickup }: Pick<CashShiftSummary, 'moneyOut' | 'ownerPickup'>): CashBalances {
  return { cashMinor: moneyOut.cashMinor + ownerPickup.cashMinor, bankMinor: moneyOut.bankMinor + ownerPickup.bankMinor }
}

export function cashShiftChange(summary: Pick<CashShiftSummary, 'moneyIn' | 'moneyOut' | 'ownerPickup'>): CashBalances {
  const paid = cashBusinessMoneyOut(summary)
  return {
    cashMinor: summary.moneyIn.cashMinor - paid.cashMinor,
    bankMinor: summary.moneyIn.bankMinor - paid.bankMinor,
  }
}

function cashReportShiftActivity(cash: CashReport) {
  const { moneyIn, moneyOut, breakdown } = cash.balances ?? cash.activity
  return { moneyIn, moneyOut, ownerPickup: breakdown.ownerPickup }
}

export function eveningCashTotals(cash: CashReport) {
  const activity = cashReportShiftActivity(cash)
  const evening = cashShiftChange(activity)
  const { opening: morningCarry, closing: withMorning } = cashReportBusinessBalances(cash)
  const startingCash = morningCarry === null ? null : cash.openingEditor.balances.cashMinor
  return {
    evening,
    moneyOut: cashBusinessMoneyOut(activity),
    morningCarry,
    startingCash,
    withMorning,
    withMorningExcludingStarting: withMorning && startingCash !== null ? withMorning.cashMinor - startingCash : null,
    withStartingCash: startingCash === null ? null : evening.cashMinor + startingCash,
  }
}

export function cashForTomorrowAllocation(cash: CashReport, tomorrowCash: number) {
  const { view, shiftSummaries, openingEditor } = cash
  if (!view.day || view.shift === 'morning') return null
  const { closing } = cashReportBusinessBalances(cash)
  if (!closing) return null

  const startingCash = openingEditor.balances.cashMinor
  const dayCash = closing.cashMinor - startingCash
  const eveningCash = view.shift === 'evening' ? cashShiftChange(cashReportShiftActivity(cash)).cashMinor
    : shiftSummaries?.evening ? cashShiftChange(shiftSummaries.evening).cashMinor : null
  return allocateCashForTomorrow(startingCash, tomorrowCash, dayCash - (eveningCash ?? 0), eveningCash)
}

export function cashBalanceSectionTotals(cash: CashReport) {
  const { opening, total, pickup } = cashReportBusinessBalances(cash)
  return cash.view.shift === 'evening'
    ? { opening: null, total: cashShiftChange(cashReportShiftActivity(cash)), pickup, label: 'eveningTotal' as const }
    : { opening, total, pickup, label: pickup.cashMinor || pickup.bankMinor ? 'balanceBeforePickup' as const
      : cash.balances ? 'total' as const : 'netActivity' as const }
}

export function cashDrawerFigures(cash: CashReport, copy: CashLabels) {
  const { balances, activity, openingEditor, view } = cash
  if (view.shift === 'evening') {
    const totals = eveningCashTotals(cash)
    return {
      cash: [
        { label: copy.morningCashWithStarting, value: totals.morningCarry?.cashMinor ?? null },
        { label: copy.dayStartingCash, value: totals.startingCash },
        { label: copy.cashSalesReceived, value: activity.breakdown.salesReceived.cashMinor },
        { label: copy.outflow, value: totals.moneyOut.cashMinor },
        { label: copy.eveningCashWithStarting, value: totals.withStartingCash },
        { label: copy.eveningCashOnly, value: totals.evening.cashMinor },
      ],
      bank: [
        { label: copy.bankSalesReceived, value: activity.breakdown.salesReceived.bankMinor },
        { label: copy.outflow, value: totals.moneyOut.bankMinor },
        { label: copy.eveningBankOnly, value: totals.evening.bankMinor },
      ],
    }
  }

  const { opening, closing, pickup } = cashReportBusinessBalances(cash)
  const cashFigures = [
    { label: pickup.cashMinor ? copy.cashBeforePickup : copy.hand, value: closing?.cashMinor ?? null },
    { label: copy.cashSalesReceived, value: activity.breakdown.salesReceived.cashMinor },
  ]
  const bankFigures = [
    { label: pickup.bankMinor ? copy.bankBeforePickup : copy.endingBank, value: closing?.bankMinor ?? null },
    { label: copy.bankSalesReceived, value: activity.breakdown.salesReceived.bankMinor },
  ]
  if (view.shift === 'total') {
    return {
      cash: [
        ...cashFigures,
        {
          label: pickup.cashMinor ? copy.cashChangeBeforePickup : copy.cashExcludingOpening,
          value: closing && opening ? closing.cashMinor - opening.cashMinor : null,
        },
      ],
      bank: bankFigures,
    }
  }

  const { moneyIn, moneyOut, breakdown } = balances ?? activity
  const change = cashShiftChange({ moneyIn, moneyOut, ownerPickup: breakdown.ownerPickup })
  const payments = [breakdown.expensesPaid, breakdown.payrollPaid, breakdown.moneyPaidToPeople,
    breakdown.stockPurchasesPaid, breakdown.otherOut]
  const paid = (account: keyof CashBalances) => payments.reduce((total, amount) => total - amount[account], 0)
  const startingCash = openingEditor.balances.cashMinor
  return {
    cash: [
      ...cashFigures,
      { label: copy.dayStartingCash, value: balances ? startingCash : null },
      { label: copy.outflow, value: paid('cashMinor') },
      { label: copy.shiftCashAfterPayments, value: change.cashMinor },
    ],
    bank: [
      ...bankFigures,
      { label: copy.outflow, value: paid('bankMinor') },
      { label: copy.shiftBankChange, value: change.bankMinor },
    ],
  }
}

export function ownerWithdrawalSections(cash: CashReport, copy: CashLabels) {
  const { pickup } = cashReportBusinessBalances(cash)
  const accounts = [
    { key: 'cashMinor', title: copy.cashTakenByOwner, amountLabel: copy.ownerPickup, leftLabel: copy.cashLeftInDrawer },
    { key: 'bankMinor', title: copy.bankWithdrawals, amountLabel: copy.bankWithdrawal, leftLabel: copy.bankBalanceLeft },
  ] as const
  return accounts.filter(({ key }) => pickup[key] !== 0).map(({ key, title, amountLabel, leftLabel }) => ({
    title,
    includesMorning: cash.openingOwnerPickup[key] !== 0,
    values: [
      { label: amountLabel, value: -pickup[key] },
      { label: leftLabel, value: cash.balances?.closing[key] ?? null },
      ...(cash.openingOwnerPickup[key] ? [{ label: copy.actualEveningOpening, value: cash.balances?.carried[key] ?? null }] : []),
    ],
  }))
}

export function openingBalanceRows(cash: CashReport, dictionary: Dictionary) {
  const { opening, closing: ending, pickup } = cashReportBusinessBalances(cash)
  if (!opening || !ending) return []
  const copy = dictionary.cashSummary
  const accounts = [
    { key: 'cashMinor', title: copy.openingCash, formula: copy.openingCashFormula,
      labels: [copy.endingCash, copy.openingCash, copy.cashChange] },
    { key: 'bankMinor', title: copy.openingBank, formula: copy.openingBankFormula,
      labels: [copy.endingBank, copy.openingBank, copy.bankChange] },
  ] as const
  return accounts.map(({ key, title, formula, labels: [endingLabel, openingLabel, changeLabel] }) => {
    const start = opening[key]
    const end = ending[key]
    return { key, title, formula: pickup[key] ? copy.openingChangeBeforePickup : formula, values: [
      { label: pickup[key] ? copy.balanceBeforePickup : endingLabel, value: end },
      { label: cash.openingOwnerPickup[key] ? copy.openingBeforePickup : openingLabel, value: start },
      { label: changeLabel, value: end - start },
    ] }
  })
}

export function cashSummaryFigures(cash: CashReport, summary: BusinessReportSummary, period: BusinessReportPeriod, dictionary: Dictionary, market: MarketProfile) {
  const copy = dictionary.cashSummary
  const daily = period === 'today' || period === 'yesterday'
  const { activity } = cash
  const withVat = market.taxMode === 'saudiVat'
  const paid = cashPaymentTotals(activity.breakdown)
  const totalSalesReceived = combinedAmount(activity.breakdown.salesReceived)
  const profitAfterExpenses = daily ? summary.salesContributionMinor - summary.expenseMinor : summary.operatingProfitMinor
  const salesAfterProductCosts = { label: copy.salesAfterProductCosts, value: summary.grossProfitMinor }
  const productCosts = [
    { label: copy.directProductCosts, value: summary.directCostMinor },
    salesAfterProductCosts,
  ]
  const invoiceSales = [
    { label: dictionary.grossSales, value: summary.grossSalesMinor },
    ...(withVat ? [{ label: dictionary.vat, value: summary.vatMinor }] : []),
    { label: dictionary.netSales, value: summary.netSalesMinor },
  ]

  return {
    invoiceSales,
    sales: [
      ...invoiceSales,
      { label: withVat ? copy.netCashReceived : copy.cashReceived, value: activity.breakdown.salesReceived.cashMinor },
      { label: withVat ? copy.netBankReceived : copy.bankReceived, value: activity.breakdown.salesReceived.bankMinor },
    ],
    productCosts,
    payments: [
      { label: copy.expensesPaid, value: paid.expensesMinor },
      { label: copy.payrollPaid, value: paid.payrollMinor },
      { label: copy.moneyPaidToPeople, value: paid.peopleMinor },
      { label: copy.stockPurchasesPaid, value: paid.stockMinor },
      { label: dictionary.totalPaid, value: paid.totalMinor },
    ],
    salesAfterPayments: totalSalesReceived === null ? null : totalSalesReceived - paid.totalMinor,
    profitAfterProductCosts: [
      { label: dictionary.netSales, value: summary.netSalesMinor },
      ...productCosts,
    ],
    profit: [
      salesAfterProductCosts,
      { label: copy.otherExpenses, value: summary.grossProfitMinor - profitAfterExpenses },
      { label: copy.profitAfterExpenses, value: profitAfterExpenses },
    ],
    totalProfitExpenses: summary.netSalesMinor - profitAfterExpenses,
    profitExpenses: [
      { label: copy.employeeCommissions, value: summary.commissionEarnedMinor },
      ...(!daily ? [{ label: dictionary.salaryConfirmed, value: summary.salaryEarnedMinor }] : []),
      { label: dictionary.operatingExpenses, value: summary.expenseMinor },
    ].filter(({ value }) => value !== 0),
    profitNote: daily ? copy.dailyProfitSalaryNote : undefined,
  }
}

type BalanceRow = { label: string; amounts: Amounts; signed?: boolean; total?: boolean }

export function cashBalanceRows(cash: CashReport, copy: CashLabels): BalanceRow[] {
  const { balances, activity } = cash
  const breakdown = balances?.breakdown ?? activity.breakdown
  const { opening, total, label } = cashBalanceSectionTotals(cash)
  const hasOpeningPickup = cash.openingOwnerPickup.cashMinor !== 0 || cash.openingOwnerPickup.bankMinor !== 0
  return [
    ...(opening ? [{ label: hasOpeningPickup ? copy.openingBeforePickup : copy.opening, amounts: opening }] : []),
    {
      label: copy.salesReceived,
      amounts: breakdown.salesReceived,
      signed: true,
    },
    ...(['otherIn', 'expensesPaid', 'payrollPaid', 'moneyPaidToPeople', 'stockPurchasesPaid', 'otherOut', 'transfers', 'adjustments'] as const)
      .map((kind) => ({ label: copy[kind], amounts: breakdown[kind], signed: true })),
    { label: copy[label], amounts: total, total: true },
  ]
}

export function cashClosingFigures(closing: CashClosing, copy: CashLabels) {
  return [
    { label: copy.expectedCash, value: closing.expectedCashMinor },
    { label: copy.actualCash, value: closing.actualCashMinor },
    { label: copy.difference, value: closing.actualCashMinor - closing.expectedCashMinor },
  ]
}

export function bankClosingFigures(closing: CashClosing, copy: CashLabels) {
  const { actualBankMinor, expectedBankMinor } = closing
  if (actualBankMinor == null || expectedBankMinor == null) return []
  return [
    { label: copy.expectedBank, value: expectedBankMinor },
    { label: copy.actualBank, value: actualBankMinor },
    { label: copy.difference, value: actualBankMinor - expectedBankMinor },
  ]
}

export function cashMovementLabels(copy: CashLabels): Record<CashLedger['kind'], string> {
  return {
    opening: copy.opening, sale: copy.cashSale, payment: copy.moneyPayment, expense: copy.paidExpense,
    payroll: copy.payrollPayout, income: copy.income, outflow: copy.outflow, transfer: copy.transfer,
    reconcile: copy.reconcile, correction: copy.correction, ownerPickup: copy.ownerPickup,
  }
}
