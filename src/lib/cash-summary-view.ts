import { z } from 'zod'

import type { CashClosing, CashLedger } from '@/payload-types'
import type { CashReport } from '@/services/cash-report'

import type { BusinessReportFilter, BusinessReportPeriod, BusinessReportSummary } from './business-report-types'
import { shiftCalendarDate } from './calendar'
import { cashPaymentTotals, salesReceivedAfterRefunds, summarizeSalesPayments, type CashBalances } from './cash'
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

export function cashReportParams(filter: BusinessReportFilter, shift: CashShift = 'total') {
  const params = new URLSearchParams({ period: filter.period })
  if (filter.period === 'custom') {
    if (filter.startDate) params.set('start', filter.startDate)
    if (filter.endDate) params.set('end', filter.endDate)
  }
  if (shift !== 'total') params.set('shift', shift)
  return params
}

export function cashSummaryHref(filter: BusinessReportFilter, { shift = 'total', page = 1 }: {
  shift?: CashShift
  page?: number
} = {}) {
  const params = cashReportParams(filter, shift)
  if (page > 1) params.set('page', String(page))
  return `${cashSummaryPath}?${params}`
}

export function cashShiftLabel(shift: CashShift, { cashSummary: copy }: Dictionary) {
  return { total: copy.shiftTotal, morning: copy.shiftMorning, evening: copy.shiftEvening }[shift]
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

export function cashDrawerFigures(cash: CashReport, copy: CashLabels, allocation?: CashForTomorrowAllocation | null, nextDayCash?: number | null) {
  const { balances, activity, openingEditor, view } = cash
  const setAside = cashSetAsideForShift(allocation, view.shift)
  const cashSales = { label: copy.cashSalesReceived, value: activity.breakdown.salesReceived.cashMinor }
  const bankSales = { label: copy.bankSalesReceived, value: activity.breakdown.salesReceived.bankMinor }
  const receipts = summarizeSalesPayments(activity.breakdown)
  const cashAfterRefunds = receipts.cash.refundsMinor
    ? [{ label: copy.cashAfterRefunds, value: salesReceivedAfterRefunds(receipts.cash) }] : []
  const bankAfterRefunds = receipts.bank.refundsMinor
    ? [{ label: copy.bankAfterRefunds, value: salesReceivedAfterRefunds(receipts.bank) }] : []
  const cashAdded = { label: copy.cashAdded, value: activity.moneyAdded.cashMinor }
  const bankAdded = { label: copy.bankAdded, value: activity.moneyAdded.bankMinor }
  const { opening, closing } = cashReportBusinessBalances(cash)
  const movements = cashReportShiftActivity(cash)
  if (view.shift === 'total') {
    const moneyOut = cashBusinessMoneyOut(movements)
    // Cash set aside for tomorrow reduces the amount available from the day.
    const cashIn = movements.moneyIn.cashMinor + Math.max(0, -setAside)
    const cashOut = moneyOut.cashMinor + Math.max(0, setAside)
    const bankIn = movements.moneyIn.bankMinor
    const bankOut = moneyOut.bankMinor
    return {
      cash: [
        { label: copy.startingCash, value: opening?.cashMinor ?? null },
        { label: copy.cashIn, value: cashIn },
        cashAdded,
        { label: copy.cashOut, value: cashOut },
        ...cashAfterRefunds,
        { label: copy.totalCashExcludingOpening, value: cashIn - cashOut },
      ],
      bank: [
        { label: copy.startingBankBalance, value: opening?.bankMinor ?? null },
        { label: copy.bankIn, value: bankIn },
        bankAdded,
        { label: copy.bankOut, value: bankOut },
        ...bankAfterRefunds,
        { label: copy.totalBankExcludingOpening, value: bankIn - bankOut },
      ],
    }
  }

  const { breakdown } = balances ?? activity
  const evening = view.shift === 'evening' ? eveningCashTotals(cash, allocation) : null
  const change = evening?.evening ?? cashAfterSetAside(cashShiftChange(movements), setAside)
  const payments = [breakdown.expensesPaid, breakdown.payrollPaid, breakdown.moneyPaidToPeople,
    breakdown.stockPurchasesPaid, breakdown.refundsPaid, breakdown.otherOut]
  const paid = (account: keyof CashBalances) => payments.reduce((total, amount) => total - amount[account], 0)
  const starting = balances ? openingEditor.balances : null
  return {
    ...(evening ? { cashOpening: [
      {
        label: copy.cashCarriedExcludingStarting,
        value: evening.morningCarry && starting ? evening.morningCarry.cashMinor - starting.cashMinor : null,
      },
      { label: copy.startingCashForTomorrow, value: nextDayCash ?? null },
    ] } : {}),
    cash: [
      { label: copy.startingCash, value: starting?.cashMinor ?? null },
      cashSales,
      ...cashAfterRefunds,
      cashAdded,
      { label: copy.outflow, value: paid('cashMinor') },
      { label: copy.shiftTotalCash, value: evening ? evening.withStartingCash : closing && closing.cashMinor - setAside },
      { label: copy.cashRemainingExcludingOpening, value: change.cashMinor },
    ],
    bank: [
      { label: copy.startingBankBalance, value: starting?.bankMinor ?? null },
      bankSales,
      ...bankAfterRefunds,
      bankAdded,
      { label: copy.outflow, value: paid('bankMinor') },
      { label: copy.shiftTotalBank, value: evening ? starting && starting.bankMinor + change.bankMinor : closing?.bankMinor ?? null },
      { label: copy.bankRemainingExcludingOpening, value: change.bankMinor },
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

export function eveningCashCarryoverFigures(cash: CashReport, copy: CashLabels, allocation?: CashForTomorrowAllocation | null) {
  const { morningCarry, withMorning, withMorningExcludingStarting } = eveningCashTotals(cash, allocation)
  if (!morningCarry || !withMorning || withMorningExcludingStarting === null) return []
  return [
    { label: copy.eveningWithMorningWithoutStarting, value: withMorningExcludingStarting },
    { label: copy.bankFromMorning, value: morningCarry.bankMinor },
    { label: copy.eveningBankWithMorning, value: withMorning.bankMinor },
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
  const daily = cash.view.shift !== 'total' || period === 'today' || period === 'yesterday'
  const { activity } = cash
  const withVat = market.taxMode === 'saudiVat'
  const paid = cashPaymentTotals(activity.breakdown)
  const receipts = summarizeSalesPayments(activity.breakdown)
  const profitAfterExpenses = daily ? summary.salesContributionMinor - summary.expenseMinor : summary.operatingProfitMinor
  const salesAfterProductCosts = { label: copy.salesAfterProductCosts, value: summary.grossProfitMinor }
  const productCosts = [
    { label: copy.directProductCosts, value: summary.directCostMinor },
    salesAfterProductCosts,
  ]
  const invoiceSales = [
    ...(summary.creditsMinor ? [
      { label: dictionary.invoiceCredit.beforeCredits, value: summary.grossSalesMinor + summary.creditsMinor },
      { label: dictionary.invoiceCredit.credits, value: -summary.creditsMinor },
    ] : []),
    { label: summary.creditsMinor ? dictionary.invoiceCredit.afterCredits : dictionary.grossSales, value: summary.grossSalesMinor },
    ...(withVat ? [{ label: dictionary.vat, value: summary.vatMinor }] : []),
    { label: dictionary.netSales, value: summary.netSalesMinor },
  ]

  return {
    sales: [
      ...invoiceSales,
      {
        label: receipts.cash.refundsMinor
          ? (withVat ? copy.netCashAfterRefunds : copy.cashAfterRefunds)
          : (withVat ? copy.netCashReceived : copy.cashReceived),
        value: salesReceivedAfterRefunds(receipts.cash),
      },
      {
        label: receipts.bank.refundsMinor
          ? (withVat ? copy.netBankAfterRefunds : copy.bankAfterRefunds)
          : (withVat ? copy.netBankReceived : copy.bankReceived),
        value: salesReceivedAfterRefunds(receipts.bank),
      },
    ],
    productCosts,
    payments: [
      { label: copy.expensesPaid, value: paid.expensesMinor },
      { label: copy.payrollPaid, value: paid.payrollMinor },
      { label: copy.moneyPaidToPeople, value: paid.peopleMinor },
      { label: copy.stockPurchasesPaid, value: paid.stockMinor },
      ...(paid.refundsMinor ? [{ label: copy.refundsPaid, value: paid.refundsMinor }] : []),
      { label: dictionary.totalPaid, value: paid.totalMinor },
    ],
    salesAfterPayments: receipts.total.remainingMinor,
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
    ...(combinedAmount(breakdown.refundsPaid) ? [{ label: copy.refundsPaid, amounts: breakdown.refundsPaid, signed: true }] : []),
    ...(breakdown.salesPaymentAdjustments.cashMinor || breakdown.salesPaymentAdjustments.bankMinor
      ? [{ label: copy.salesPaymentAdjustments, amounts: breakdown.salesPaymentAdjustments, signed: true }] : []),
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
    reconcile: copy.reconcile, correction: copy.correction, ownerPickup: copy.ownerPickup, refund: copy.refundsPaid,
  }
}
