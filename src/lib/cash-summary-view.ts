import { z } from 'zod'

import type { CashClosing, CashLedger } from '@/payload-types'
import type { CashReport } from '@/services/cash-report'

import type { BusinessReportFilter, BusinessReportPeriod, BusinessReportSummary } from './business-report-types'
import { shiftCalendarDate } from './calendar'
import { cashPaymentTotals, type CashBalances } from './cash'
import { allocateCashForTomorrow, type CashForTomorrowAllocation } from './cash-for-tomorrow'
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

export function cashSummaryDayHref(day: string, today: string, shift: CashShift) {
  const filter: BusinessReportFilter = day === today ? { period: 'today' }
    : day === shiftCalendarDate(today, -1) ? { period: 'yesterday' }
    : { period: 'custom', startDate: day, endDate: day }
  return cashSummaryHref(filter, { shift })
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

export function eveningCashTotals(cash: CashReport, allocation?: CashForTomorrowAllocation | null) {
  const activity = cashReportShiftActivity(cash)
  const evening = cashAfterSetAside(cashShiftChange(activity), cashSetAsideForShift(allocation, 'evening'))
  const { opening: morningOpening, closing } = cashReportBusinessBalances(cash)
  const morningCarry = morningOpening && cashAfterSetAside(morningOpening, cashSetAsideForShift(allocation, 'morning'))
  const withMorning = closing && cashAfterSetAside(closing, cashSetAsideForShift(allocation, 'total'))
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

export function cashForTomorrowAllocation(cash: CashReport, tomorrowCash?: number | null, needsReview = false) {
  const { shiftSummaries, openingEditor } = cash
  if (!shiftSummaries || tomorrowCash == null || needsReview) return null
  const { morning, evening } = shiftSummaries
  const { closing } = cashBusinessBalances(morning)
  if (!closing) return null

  const startingCash = openingEditor.balances.cashMinor
  const eveningCash = evening ? cashShiftChange(evening).cashMinor : null
  return allocateCashForTomorrow(startingCash, tomorrowCash, closing.cashMinor - startingCash, eveningCash)
}

export function cashSetAsideForShift(allocation: CashForTomorrowAllocation | null | undefined, shift: CashShift) {
  return (shift === 'total' ? allocation?.change : allocation?.[shift]?.adjustment) ?? 0
}

export function cashAfterSetAside(balance: CashBalances, amount: number): CashBalances {
  return { ...balance, cashMinor: balance.cashMinor - amount }
}

export function cashSetAsideFigure(amount: number, copy: CashLabels) {
  return { label: amount < 0 ? copy.releasedStartingCash : copy.setAsideForTomorrow, value: Math.abs(amount) }
}

export function cashBalanceSectionTotals(cash: CashReport, allocation?: CashForTomorrowAllocation | null) {
  if (!cash.singleDay) {
    const { net, breakdown } = cash.activity
    return { opening: null, total: cashBeforeOwnerPickup(net, breakdown.ownerPickup), label: 'netActivity' as const }
  }
  const shift = cash.view.shift
  const setAside = cashSetAsideForShift(allocation, shift)
  if (shift === 'evening') {
    return { opening: null, total: cashAfterSetAside(cashShiftChange(cashReportShiftActivity(cash)), setAside), label: 'eveningTotal' as const }
  }
  const { opening, total } = cashReportBusinessBalances(cash)
  return { opening, total: cashAfterSetAside(total, setAside), label: cash.balances ? 'total' as const : 'netActivity' as const }
}

export function cashBalanceActivity({ singleDay, balances, activity }: CashReport) {
  return singleDay ? balances ?? activity : activity
}

export function cashDrawerFigures(cash: CashReport, copy: CashLabels, allocation?: CashForTomorrowAllocation | null) {
  const { balances, activity, openingEditor, view } = cash
  const setAside = cashSetAsideForShift(allocation, view.shift)
  if (view.shift === 'evening') {
    const totals = eveningCashTotals(cash, allocation)
    return {
      cash: [
        { label: copy.morningCashWithStarting, value: totals.morningCarry?.cashMinor ?? null },
        { label: copy.dayStartingCash, value: totals.startingCash },
        { label: copy.cashSalesReceived, value: activity.breakdown.salesReceived.cashMinor },
        { label: copy.outflow, value: totals.moneyOut.cashMinor },
        { ...cashSetAsideFigure(setAside, copy), value: allocation ? Math.abs(setAside) : null },
      ],
      bank: [
        { label: copy.bankSalesReceived, value: activity.breakdown.salesReceived.bankMinor },
        { label: copy.outflow, value: totals.moneyOut.bankMinor },
        { label: copy.eveningBankOnly, value: totals.evening.bankMinor },
      ],
    }
  }

  const { opening, closing } = cashReportBusinessBalances(cash)
  const cashFigures = [
    { label: copy.cashBalance, value: closing && closing.cashMinor - setAside },
    { label: copy.cashSalesReceived, value: activity.breakdown.salesReceived.cashMinor },
  ]
  const bankFigures = [
    { label: copy.bankBalance, value: closing?.bankMinor ?? null },
    { label: copy.bankSalesReceived, value: activity.breakdown.salesReceived.bankMinor },
  ]
  if (view.shift === 'total') {
    return {
      cash: [
        ...cashFigures,
        {
          label: copy.cashChange,
          value: closing && opening ? closing.cashMinor - opening.cashMinor - setAside : null,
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
      { label: copy.shiftCashAfterPayments, value: change.cashMinor - setAside },
    ],
    bank: [
      ...bankFigures,
      { label: copy.outflow, value: paid('bankMinor') },
      { label: copy.shiftBankChange, value: change.bankMinor },
    ],
  }
}

export function eveningCashResultFigures(cash: CashReport, copy: CashLabels, allocation?: CashForTomorrowAllocation | null) {
  const totals = eveningCashTotals(cash, allocation)
  return [
    { label: copy.eveningCashWithStarting, value: totals.withStartingCash },
    { label: copy.eveningCashOnly, value: totals.evening.cashMinor },
    { label: copy.totalCashWithMorning, value: totals.withMorning?.cashMinor ?? null },
  ]
}

export function ownerWithdrawalSections(cash: CashReport, copy: CashLabels) {
  const pickup = cash.singleDay ? cashReportBusinessBalances(cash).pickup : cash.activity.breakdown.ownerPickup
  const accounts = [
    { key: 'cashMinor', title: copy.cashTakenByOwner, amountLabel: copy.ownerPickup, leftLabel: copy.cashLeftInDrawer },
    { key: 'bankMinor', title: copy.bankWithdrawals, amountLabel: copy.bankWithdrawal, leftLabel: copy.bankBalanceLeft },
  ] as const
  return accounts.filter(({ key }) => pickup[key] !== 0).map(({ key, title, amountLabel, leftLabel }) => ({
    title,
    includesMorning: cash.openingOwnerPickup[key] !== 0,
    values: [
      { label: amountLabel, value: -pickup[key] },
      ...(cash.singleDay ? [{ label: leftLabel, value: cash.balances?.closing[key] ?? null }] : []),
      ...(cash.openingOwnerPickup[key] ? [{ label: copy.actualEveningOpening, value: cash.balances?.carried[key] ?? null }] : []),
    ],
  }))
}

export function openingBalanceRows(cash: CashReport, dictionary: Dictionary, allocation?: CashForTomorrowAllocation | null) {
  if (!cash.singleDay) return []
  const { opening, closing } = cashReportBusinessBalances(cash)
  if (!opening || !closing) return []
  const ending = cashAfterSetAside(closing, cashSetAsideForShift(allocation, cash.view.shift))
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
    return { key, title, formula, values: [
      { label: endingLabel, value: end },
      { label: openingLabel, value: start },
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

export function cashBalanceRows(cash: CashReport, copy: CashLabels, allocation?: CashForTomorrowAllocation | null): BalanceRow[] {
  const { breakdown } = cashBalanceActivity(cash)
  const { opening, total, label } = cashBalanceSectionTotals(cash, allocation)
  const setAside = cashSetAsideForShift(allocation, cash.view.shift)
  return [
    ...(opening ? [{ label: copy.opening, amounts: opening }] : []),
    {
      label: copy.salesReceived,
      amounts: breakdown.salesReceived,
      signed: true,
    },
    ...(['otherIn', 'expensesPaid', 'payrollPaid', 'moneyPaidToPeople', 'stockPurchasesPaid', 'otherOut', 'transfers', 'adjustments'] as const)
      .map((kind) => ({ label: copy[kind], amounts: breakdown[kind], signed: true })),
    ...(setAside ? [{ label: cashSetAsideFigure(setAside, copy).label, amounts: { cashMinor: -setAside, bankMinor: 0 }, signed: true }] : []),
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
