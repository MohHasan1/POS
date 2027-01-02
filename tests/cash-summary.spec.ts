import config from '@payload-config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, it } from 'node:test'
import { getPayload } from 'payload'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { CashClosingPanel } from '@/components/cash/CashClosingPanel'
import { CashDrawerSummary } from '@/components/cash/CashDrawerSummary'
import { CashOwnerWithdrawals } from '@/components/cash/CashOwnerWithdrawals'
import { CashEveningCarryover } from '@/components/cash/CashEveningCarryover'
import { CashShiftSummaries } from '@/components/cash/CashShiftSummaries'
import { CashSummaryDocument } from '@/components/cash/CashSummaryDocument'
import { FinancialOverview } from '@/components/cash/FinancialOverview'
import { resolveBusinessReportPeriod } from '@/lib/business-report-periods'
import { dateInputToISOString, getPeriodBounds, shiftCalendarDate, todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { cashMovementDeltas, cashMovementExceedsBalance, cashMovementSchema, projectCashMovement } from '@/lib/cash'
import { cashClosingReviewRevision } from '@/lib/cash-closing-review'
import { allocateCashForTomorrow } from '@/lib/cash-for-tomorrow'
import { cashBalanceActivity, cashBalanceRows, cashBalanceSectionTotals, cashBusinessBalances, cashBusinessMoneyOut, cashDrawerFigures, cashForTomorrowAllocation, cashReportBusinessBalances, cashReportFilter, cashReportParams, cashSummaryDayHref, cashSummaryFigures, eveningCashResultFigures, eveningCashTotals, openingBalanceRows, ownerWithdrawalSections } from '@/lib/cash-summary-view'
import { dictionaryForLocale } from '@/lib/localization'
import { MARKET_PROFILES } from '@/lib/market'
import type { CashLedger } from '@/payload-types'
import { getBusinessReport } from '@/services/business-reporting'
import { closeCashDay, confirmCashClosingReview, getCashClosingForReport, getPreviousClosingCash } from '@/services/cash-closing'
import { changeCashMovementShift, getCashMovementBalances, getCashReport, getCurrentCashBalances, getExpenseCashLinks, recordCashMovement, saveDailyCashOpening, startCashTracking, startEveningShift, summarizeCash } from '@/services/cash-report'
import { cashPaymentTime } from '@/services/cash-postings'
import { getCashSummary } from '@/services/cash-summary'
import { classifyCashSales, confirmBankReceipt, correctSalePaymentMethod, getCashSaleReview, getInvoiceSaleReceipt } from '@/services/cash-sale-review'
import { createEmployee } from '@/services/employees'
import { createExpenseCategory, createVariableExpense, updateExpense, voidExpense } from '@/services/expenses'
import { correctHistoricalSaleDate } from '@/services/historical-sale-date'
import { createMoneyAccount, createMoneyPayment, createMoneyPerson, getInvoicePaymentSummaries, updateMoneyAccount, voidMoneyAccount, voidMoneyPayment } from '@/services/money'
import { updateMoneyEntry } from '@/services/money-entry-edits'
import { createPayrollPayout, updatePayrollEntry } from '@/services/payroll'
import { createProduct } from '@/services/products'
import { getReportSalesPayments } from '@/services/report-sales-payments'
import { finalizeInvoiceWithSettlement } from '@/services/sale-settlement'
import { createSplitPayment } from '@/services/money-split-payments'
import { confirmFunding, getFundingReview } from '@/services/funding-review'
import { getSalesDashboard } from '@/services/sales-reporting'
import { isCountryLocked, updateShopSettings } from '@/services/settings'
import { decodeZatcaQr } from '@/lib/zatca-qr'

it('uses the change in starting cash and funds increases from Evening before Morning', () => {
  assert.deepEqual(allocateCashForTomorrow(4_000, 6_000, 7_000, 3_000), {
    change: 2_000, evening: { adjustment: 2_000, cashLeft: 1_000 }, morning: { adjustment: 0, cashLeft: 7_000 },
  })
  assert.deepEqual(allocateCashForTomorrow(4_000, 6_000, 7_000, 1_200), {
    change: 2_000, evening: { adjustment: 1_200, cashLeft: 0 }, morning: { adjustment: 800, cashLeft: 6_200 },
  })
  assert.deepEqual(allocateCashForTomorrow(4_000, 3_000, 7_000, 1_200), {
    change: -1_000, evening: { adjustment: -1_000, cashLeft: 2_200 }, morning: { adjustment: 0, cashLeft: 7_000 },
  })
  assert.deepEqual(allocateCashForTomorrow(4_000, 6_000, 7_000, null), {
    change: 2_000, evening: null, morning: { adjustment: 2_000, cashLeft: 5_000 },
  })
})

for (const market of [MARKET_PROFILES.SA, MARKET_PROFILES.BD]) {
  it(`carries balances across local midnight and month-end in ${market.timeZone}`, () => {
    const midnight = new Date(dateInputToISOString('2026-12-01', market))
    const now = new Date(midnight.getTime() + 3_600_000)
    const entry = (id: string, time: number, cashMinor: number, bankMinor = 0): CashLedger => ({
      id, cashMinor, bankMinor, countryCode: market.countryCode, currencyCode: market.currencyCode,
      effectiveAt: new Date(time).toISOString(), kind: id === 'opening' ? 'opening' : 'sale',
      createdAt: now.toISOString(), updatedAt: now.toISOString(),
    })
    const opening = entry('opening', midnight.getTime() - 43_200_000, 800, 1_200)
    const rows = [
      entry('before-opening', midnight.getTime() - 43_200_001, 90_000),
      entry('previous-day', midnight.getTime() - 1, 100),
      entry('new-month', midnight.getTime(), 0, 300),
      entry('future', now.getTime() + 1, 200_000),
    ]

    const previous = resolveBusinessReportPeriod({ period: 'previousMonth' }, market, now).selected
    assert.deepEqual(summarizeCash(opening, rows, previous, now)?.closing, { cashMinor: 900, bankMinor: 1_200 })
    const month = resolveBusinessReportPeriod({ period: 'month' }, market, now).selected
    const current = summarizeCash(opening, rows, month, now)!
    assert.deepEqual(current.carried, { cashMinor: 900, bankMinor: 1_200 })
    assert.deepEqual(current.closing, { cashMinor: 900, bankMinor: 1_500 })
    assert.deepEqual(current.history.map(({ id }) => id), ['new-month'])
    assert.equal(summarizeCash(opening, rows, { end: opening.effectiveAt }, now), null)

    const earlier = dateInputToISOString('2026-11-30', market)
    assert.equal(cashPaymentTime(earlier, market, now), earlier)
    assert.equal(cashPaymentTime(dateInputToISOString('2026-12-01', market), market, now), now.toISOString())

    const today = todayDateInput(market, now)
    const previousDay = shiftCalendarDate(today, -1)
    assert.equal(previousDay, '2026-11-30')
    assert.equal(cashSummaryDayHref(previousDay, today, 'evening'), '/reports/cash?period=yesterday&shift=evening')
    assert.equal(cashSummaryDayHref(shiftCalendarDate(previousDay, 1), today, 'evening'), '/reports/cash?period=today&shift=evening')
    assert.equal(cashSummaryDayHref(shiftCalendarDate(previousDay, -1), today, 'morning'),
      '/reports/cash?period=custom&start=2026-11-29&end=2026-11-29&shift=morning')
  })
}

describe('cash tracking with real source records', () => {
  const rows: { collection: 'expenses' | 'money-payments' | 'money-accounts' | 'invoices' | 'products' |
    'money-people' | 'employees' | 'employee-payroll-entries' | 'expense-categories' | 'receipt-vouchers' | 'cash-closings' | 'cash-handovers'; id: string }[] = []
  const market = MARKET_PROFILES.SA

  const keep = <T extends { id: string }>(collection: typeof rows[number]['collection'], record: T) => {
    rows.unshift({ collection, id: record.id })
    return record
  }

  afterEach(async () => {
    const payload = await getPayload({ config })
    await payload.delete({ collection: 'cash-ledger', where: { id: { exists: true } } })
    for (const { collection, id } of rows.splice(0)) {
      await payload.delete({ collection, id })
    }
  })

  it('shows the bank balance as a fourth card and hides empty spending details', async () => {
    const date = todayDateInput(market)
    await saveDailyCashOpening({ date, cashMinor: 239_500, bankMinor: 8_000 })
    const cash = await getCashReport({ period: 'today' }, market, 1)
    const dictionary = dictionaryForLocale('en')
    for (const print of [false, true]) {
      const html = renderToStaticMarkup(createElement(FinancialOverview, {
        cash, dictionary, print, withVat: true, profit: 0, money: (value: number) => (value / 100).toFixed(2),
      }))
      assert.equal(html.match(/data-slot="card"/g)?.length, 4)
      assert.match(html, /data-slot="card-title"[^>]*>Bank balance \(excl\. VAT\)<\/h3>.*>80\.00<\/p>/)
      assert.doesNotMatch(html, /By funding source|By payment type|Register cash|Money out details/)
    }
  })

  for (const profile of [MARKET_PROFILES.SA, MARKET_PROFILES.BD]) {
    it(`calculates profit separately for each ${profile.countryCode} shift and prints the selected shift`, async () => {
      await updateShopSettings({
        countryCode: profile.countryCode, businessAddress: 'Fixture address', sellerNameEnglish: 'Shift profit',
        sellerNameArabic: 'متجر الاختبار', vatNumber: '310000000000003',
      })
      const date = '2026-11-28'
      const start = Date.parse(dateInputToISOString(date, profile))
      const at = (hour: number) => new Date(start + hour * 3_600_000)
      const filter = { period: 'custom', startDate: date, endDate: date } as const
      const summary = (shift: 'morning' | 'evening' | 'total') => getCashSummary(filter, 'en', 1, shift)
      await saveDailyCashOpening({ date, cashMinor: 4_000, bankMinor: 1_000 })
      keep('cash-handovers', await startEveningShift(date, at(12)))
      const product = keep('products', await createProduct({
        nameEnglish: 'Shift sales', priceMinor: 10_000, unitCostMinor: 2_000, priceIncludesVat: false, vatCategory: 'standard',
      }))
      for (const [hour, cashAccount] of [[8, 'cash'], [12, 'bank']] as const) {
        const { invoice } = await finalizeInvoiceWithSettlement({
          idempotencyKey: randomUUID(), invoiceType: 'sales',
          items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 10_000 }],
        }, { issuedAt: at(hour), cashAccount, entrySource: 'paperBackfill' })
        keep('invoices', invoice)
      }
      const category = keep('expense-categories', await createExpenseCategory('Shift bills'))
      const expense = keep('expenses', await createVariableExpense({
        idempotencyKey: randomUUID(), billDate: date, paidAt: date, name: 'Utilities', categoryId: category.id,
        totalMinor: 1_500, vatMinor: 0, paymentStatus: 'paid', paymentMethod: 'bank', affectsProfit: true,
      }))
      const supplier = keep('money-people', await createMoneyPerson({ name: 'Service provider' }))
      const record = keep('money-accounts', await createMoneyAccount({
        idempotencyKey: randomUUID(), direction: 'weOwe', kind: 'other',
        recordDate: date, personId: supplier.id, originalAmountMinor: 500,
      }))
      keep('money-payments', await createMoneyPayment({
        idempotencyKey: randomUUID(), paymentDate: date, paymentMethod: 'cash', accountId: record.id,
        amountMinor: 500, affectsProfit: true,
      }))
      const expensePosting = (await summary('morning')).cash.activity.history.find(({ activeSource }) => activeSource === 'expense:' + expense.id)
      assert(expensePosting)
      await changeCashMovementShift({ movementId: expensePosting.id, shift: 'evening' })
      const [morning, evening, total] = await Promise.all([summary('morning'), summary('evening'), summary('total')])
      assert.deepEqual(morning.business.profitBySource, { cashMinor: 7_500, bankMinor: 0, otherMinor: 0 })
      assert.deepEqual(evening.business.profitBySource, { cashMinor: 0, bankMinor: 6_500, otherMinor: 0 })
      assert.equal(total.business.summary.operatingProfitMinor, 14_000)
      for (const [shift, profit] of [[morning, 7_500], [evening, 6_500]] as const) {
        const { cash, business } = shift
        assert.equal(business.summary.invoiceCount, 1)
        assert.equal(business.summary.netSalesMinor, 10_000)
        assert.equal(business.summary.vatMinor, profile.countryCode === 'SA' ? 1_500 : 0)
        assert.equal(business.summary.directCostMinor, 2_000)
        assert.equal(business.summary.operatingProfitMinor, profit)
        const html = renderToStaticMarkup(createElement(CashSummaryDocument, {
          cash, report: business, closing: null, dictionary: dictionaryForLocale('en'), locale: 'en',
        }))
        assert.match(html, /Cash profit[\s\S]*Bank profit[\s\S]*Profit after expenses/)
        assert(html.includes((profit / 100).toFixed(2)))
        assert(!html.includes('140.00'))
      }
    })

    it(`splits one ${profile.timeZone} business day at the saved handover`, async () => {
      await updateShopSettings({
        businessAddress: 'Fixture address',
        countryCode: profile.countryCode,
        sellerNameArabic: 'متجر الاختبار',
        sellerNameEnglish: 'Shift Fixture Shop',
        vatNumber: '310000000000003',
      })
      const businessDate = '2026-11-28'
      const dayStart = Date.parse(dateInputToISOString(businessDate, profile))
      const handoverTime = new Date(dayStart + 13 * 3_600_000)
      const filter = { period: 'today' } as const
      await saveDailyCashOpening({ date: businessDate, cashMinor: 1000, bankMinor: 800 })

      const before = await getCashReport(filter, profile, 1, handoverTime, undefined, 'evening')
      assert.equal(before.view.shift, 'total')
      assert.equal(before.view.canStartEvening, true)
      assert.equal(before.shiftSummaries?.evening, null)
      assert.deepEqual(before.shiftSummaries?.morning.closing, { cashMinor: 1000, bankMinor: 800 })
      await assert.rejects(startEveningShift('2026-11-27', handoverTime), /current business day/)

      const handover = keep('cash-handovers', await startEveningShift(businessDate, handoverTime))
      const now = new Date(handoverTime.getTime() + 1_000)
      assert.deepEqual(await startEveningShift(businessDate, now), handover)

      const payload = await getPayload({ config })
      for (const [id, kind, offset, cashMinor, bankMinor] of [
        ['morning-income', 'income', -3, 500, 300],
        ['morning-expense', 'expense', -2, -200, -100],
        ['morning-payroll', 'payroll', -1, -100, 0],
        ['evening-payment', 'expense', 0, -700, -25],
        ['evening-bank', 'income', 1, 0, 200],
        ['evening-outflow', 'outflow', 2, -50, 0],
        ['evening-transfer', 'transfer', 3, -50, 50],
      ] as const) {
        await payload.create({ collection: 'cash-ledger', data: {
          id, effectiveAt: new Date(handoverTime.getTime() + offset).toISOString(),
          countryCode: profile.countryCode, currencyCode: profile.currencyCode,
          kind, cashMinor, bankMinor,
        } })
      }
      const report = (shift: 'total' | 'morning' | 'evening') =>
        getCashReport(filter, profile, 1, now, undefined, shift)
      const total = await report('total')
      const morning = await report('morning')
      const evening = await report('evening')
      const ids = (result: typeof total) => result.activity.history.map(({ id }) => id)
      assert.deepEqual(ids(morning), ['morning-payroll', 'morning-expense', 'morning-income'])
      assert.deepEqual(ids(evening), ['evening-transfer', 'evening-outflow', 'evening-bank', 'evening-payment'])
      assert.deepEqual([...ids(evening), ...ids(morning)], ids(total))
      assert.deepEqual(morning.balances?.closing, { cashMinor: 1200, bankMinor: 1000 })
      assert.deepEqual(evening.balances?.carried, morning.balances?.closing)
      assert.deepEqual(evening.balances?.closing, { cashMinor: 400, bankMinor: 1225 })
      assert.deepEqual(evening.balances?.closing, total.balances?.closing)
      for (const [shift, report] of [['morning', morning], ['evening', evening]] as const) {
        assert.deepEqual(total.shiftSummaries?.[shift], {
          opening: report.balances?.carried,
          openingOwnerPickup: report.openingOwnerPickup,
          moneyIn: report.balances?.moneyIn,
          moneyOut: report.balances?.moneyOut,
          moneyAdded: report.activity.moneyAdded,
          ownerPickup: report.balances?.breakdown.ownerPickup,
          closing: report.balances?.closing,
        })
      }
      const dictionary = dictionaryForLocale('en')
      const labels = dictionary.cashSummary
      assert.deepEqual(cashDrawerFigures(morning, labels), {
        cash: [
          { label: labels.startingCash, value: 1000 },
          { label: labels.cashSalesReceived, value: 0 },
          { label: labels.cashAdded, value: 500 },
          { label: labels.outflow, value: 300 },
          { label: labels.shiftTotalCash, value: 1200 },
          { label: labels.cashRemainingExcludingOpening, value: 200 },
        ],
        bank: [
          { label: labels.startingBankBalance, value: 800 },
          { label: labels.bankSalesReceived, value: 0 },
          { label: labels.bankAdded, value: 300 },
          { label: labels.outflow, value: 100 },
          { label: labels.shiftTotalBank, value: 1000 },
          { label: labels.bankRemainingExcludingOpening, value: 200 },
        ],
      })
      assert.deepEqual(cashDrawerFigures(evening, labels), {
        cashOpening: [
          { label: labels.cashCarriedExcludingStarting, value: 200 },
          { label: labels.startingCashForTomorrow, value: null },
        ],
        cash: [
          { label: labels.startingCash, value: 1000 },
          { label: labels.cashSalesReceived, value: 0 },
          { label: labels.cashAdded, value: 0 },
          { label: labels.outflow, value: 750 },
          { label: labels.shiftTotalCash, value: 200 },
          { label: labels.cashRemainingExcludingOpening, value: -800 },
        ],
        bank: [
          { label: labels.startingBankBalance, value: 800 },
          { label: labels.bankSalesReceived, value: 0 },
          { label: labels.bankAdded, value: 200 },
          { label: labels.outflow, value: 25 },
          { label: labels.shiftTotalBank, value: 1025 },
          { label: labels.bankRemainingExcludingOpening, value: 225 },
        ],
      })
      assert.deepEqual(eveningCashTotals(evening), {
        evening: { cashMinor: -800, bankMinor: 225 }, moneyOut: { cashMinor: 800, bankMinor: 25 },
        morningCarry: { cashMinor: 1200, bankMinor: 1000 }, startingCash: 1000,
        withMorning: { cashMinor: 400, bankMinor: 1225 }, withMorningExcludingStarting: -600, withStartingCash: 200,
      })
      const allocation = cashForTomorrowAllocation(evening, 350)
      assert.deepEqual(allocation, {
        change: -650, evening: { adjustment: -650, cashLeft: -150 }, morning: { adjustment: 0, cashLeft: 200 },
      })
      assert.deepEqual(cashForTomorrowAllocation(total, 350), allocation)
      assert.deepEqual(cashForTomorrowAllocation(morning, 350), allocation)
      const eveningBalance = cashBalanceRows(evening, labels)
      assert(!eveningBalance.some(({ label }) => label === labels.opening))
      assert.deepEqual(eveningBalance.at(-1), {
        label: labels.eveningTotal, amounts: { cashMinor: -800, bankMinor: 225 }, total: true,
      })
      const carryover = renderToStaticMarkup(createElement(CashEveningCarryover, { cash: evening, allocation: null, dictionary, money: String }))
      assert.match(carryover, /Cash with Morning, excluding starting cash<\/dt>[\s\S]*?>-600<\/dd>/)

      const closingTime = new Date(handoverTime.getTime() - 1)
      const withdrawal = {
        businessDate, requestId: randomUUID(), expectedCashMinor: 1200, expectedBankMinor: 1000,
        actualCashMinor: 1200, actualBankMinor: 1000, ownerPickupMinor: 0, bankPickupMinor: 250, note: '',
      }
      assert.deepEqual(await closeCashDay(withdrawal, closingTime), { status: 'saved' })
      const closing = await getCashClosingForReport(filter, profile, now)
      assert(closing?.closing)
      keep('cash-closings', closing.closing)
      const bankOnly = await report('evening')
      assert.deepEqual(bankOnly.balances?.carried, { cashMinor: 1200, bankMinor: 750 })
      assert.deepEqual(ownerWithdrawalSections(bankOnly, labels).map(({ title, values }) => [title, ...values.map(({ value }) => value)]),
        [[labels.bankWithdrawals, 250, 975, 750]])

      assert.deepEqual(await closeCashDay({
        ...withdrawal, requestId: randomUUID(), revision: withdrawal.requestId, ownerPickupMinor: 200, bankPickupMinor: 300,
      }, now), { status: 'saved' })
      const after = await report('evening')
      assert.deepEqual(after.balances?.carried, { cashMinor: 1000, bankMinor: 700 })
      assert.deepEqual(after.balances?.closing, { cashMinor: 200, bankMinor: 925 })
      assert.deepEqual(cashReportBusinessBalances(after).closing, evening.balances?.closing)
      assert.deepEqual(cashDrawerFigures(after, labels), cashDrawerFigures(evening, labels))
      assert.deepEqual(cashBalanceRows(after, labels), eveningBalance)
      const totalAfter = await report('total')
      assert(totalAfter.shiftSummaries?.evening)
      assert.deepEqual(cashBusinessBalances(totalAfter.shiftSummaries.evening).closing, evening.balances?.closing)
      const summary = renderToStaticMarkup(createElement(CashShiftSummaries, {
        ...totalAfter.shiftSummaries, dictionary, money: String, isToday: true,
      }))
      assert.match(summary, /Morning \+ Evening<\/th>[\s\S]*Evening only<\/th>[\s\S]*>400<\/span>[\s\S]*>-800<\/td>/)
      assert.deepEqual(ownerWithdrawalSections(after, labels).map(({ title, values }) => [title, ...values.map(({ value }) => value)]),
        [[labels.cashTakenByOwner, 200, 200, 1000], [labels.bankWithdrawals, 300, 925, 700]])
      const sections = renderToStaticMarkup(createElement(CashOwnerWithdrawals, { cash: after, dictionary, money: String }))
      assert.match(sections, /Cash taken by owner[\s\S]*Cash left in drawer[\s\S]*Bank withdrawals[\s\S]*Bank balance left/)

      const nextDay = new Date(dateInputToISOString('2026-11-29', profile))
      const past = await getCashReport({ period: 'yesterday' }, profile, 1, nextDay, undefined, 'evening')
      assert.equal(past.view.shift, 'evening')
      assert.equal(past.view.canStartEvening, false)
      assert.deepEqual(ids(past), ids(evening))
      const month = await getCashReport({ period: 'month' }, profile, 1, nextDay, undefined, 'evening')
      assert.equal(month.view.available, false)
      assert.equal(month.shiftSummaries, null)

      const move = { movementId: 'evening-payment', shift: 'morning' } as const
      assert.deepEqual(await changeCashMovementShift(move, now), { status: 'saved' })
      assert.deepEqual(await changeCashMovementShift(move, now), { status: 'saved' })
      assert.deepEqual(await changeCashMovementShift({ ...move, movementId: 'evening-bank' }, now), { status: 'unavailable' })
      const reassignedMorning = await report('morning')
      const reassignedEvening = await report('evening')
      const moved = reassignedMorning.activity.history.find(({ id }) => id === move.movementId)
      assert(moved?.canChangeShift)
      assert.equal(moved.shift, 'morning')
      assert.equal(moved.effectiveAt, handoverTime.toISOString())
      assert.deepEqual(reassignedMorning.balances?.closing, { cashMinor: 300, bankMinor: 675 })
      assert.deepEqual(reassignedEvening.balances?.carried, reassignedMorning.balances?.closing)
      assert(!ids(reassignedEvening).includes(move.movementId))
      const reassignedTotal = await report('total')
      assert.deepEqual(reassignedTotal.balances?.closing, totalAfter.balances?.closing)
      assert.deepEqual(reassignedTotal.activity.breakdown, totalAfter.activity.breakdown)
      assert.deepEqual(await changeCashMovementShift({ ...move, shift: 'evening' }, now), { status: 'saved' })
      assert.deepEqual(ids(await report('evening')), ids(after))

      const deposit = {
        id: randomUUID(), date: businessDate, shift: 'morning', kind: 'income', cashMinor: 100, bankMinor: 50, note: 'Morning deposit',
      } as const
      const expense = {
        id: randomUUID(), date: businessDate, shift: 'evening', kind: 'outflow', cashMinor: 60, bankMinor: 25, note: 'Evening withdrawal',
      } as const
      await recordCashMovement(deposit, nextDay)
      assert.equal((await recordCashMovement(deposit, nextDay)).id, deposit.id)
      const recordedExpense = await recordCashMovement(expense, nextDay)
      assert.equal(recordedExpense.effectiveAt, handover.startedAt)
      const transfer = {
        id: randomUUID(), date: businessDate, shift: 'evening', kind: 'transfer', account: 'bank', amountMinor: 40, note: '',
      } as const
      await recordCashMovement(transfer, nextDay)
      const [pastMorning, pastEvening, pastTotal] = await Promise.all((['morning', 'evening', 'total'] as const).map((shift) =>
        getCashReport({ period: 'yesterday' }, profile, 'all', nextDay, undefined, shift)))
      assert(ids(pastMorning).includes(deposit.id))
      assert(!ids(pastEvening).includes(deposit.id))
      assert(!ids(pastMorning).includes(expense.id))
      assert(ids(pastEvening).includes(expense.id))
      assert(ids(pastEvening).includes(transfer.id))
      assert.equal(ids(pastTotal).filter((id) => id === deposit.id).length, 1)
      assert.deepEqual(pastTotal.balances?.closing, { cashMinor: 280, bankMinor: 910 })
      assert.deepEqual(await getCashMovementBalances(profile, businessDate, nextDay, undefined, 'morning'), { cashMinor: 280, bankMinor: 750 })
      await assert.rejects(recordCashMovement({ ...expense, id: randomUUID(), shift: 'morning', cashMinor: 281 }, nextDay), /exceeds the available balance/)
      await assert.rejects(recordCashMovement({ ...expense, id: randomUUID(), date: '2026-11-27' }, nextDay), /no saved Morning and Evening split/)
      assert((await getCashClosingForReport({ period: 'yesterday' }, profile, nextDay, pastTotal.dayClosing))?.needsReview)
    })
  }

  it('explains next-day cash in the shift cards, daily calculation and PDF after closing edits', async () => {
    await updateShopSettings({
      businessAddress: 'Riyadh', countryCode: 'SA', sellerNameArabic: 'متجر الاختبار',
      sellerNameEnglish: 'Cash Reserve Fixture', vatNumber: '310000000000003',
    })
    const businessDate = '2026-11-30'
    const start = Date.parse(dateInputToISOString(businessDate, market))
    const at = (hour: number) => new Date(start + hour * 3_600_000)
    await saveDailyCashOpening({ date: businessDate, cashMinor: 4_000, bankMinor: 2_000 })
    keep('cash-handovers', await startEveningShift(businessDate, at(12)))
    const payload = await getPayload({ config })
    for (const [hour, kind, cashMinor] of [[9, 'income', 10_000], [13, 'income', 33_500], [14, 'expense', -1_000]] as const) {
      await payload.create({ collection: 'cash-ledger', data: {
        id: randomUUID(), effectiveAt: at(hour).toISOString(), kind, cashMinor, bankMinor: 0,
        countryCode: market.countryCode, currencyCode: market.currencyCode,
      } })
    }
    const filter = { period: 'custom', startDate: businessDate, endDate: businessDate } as const
    const [total, morning, evening] = await Promise.all((['total', 'morning', 'evening'] as const).map((shift) =>
      getCashReport(filter, market, 'all', at(17), undefined, shift)))
    const dictionary = dictionaryForLocale('en')
    const copy = dictionary.cashSummary
    const results = (allocation?: ReturnType<typeof cashForTomorrowAllocation>) =>
      eveningCashResultFigures(evening, copy, allocation).map(({ value }) => value)
    assert.deepEqual(results(), [36_500, 32_500, 46_500])

    const input = {
      businessDate, requestId: randomUUID(), expectedCashMinor: 46_500, actualCashMinor: 46_500,
      ownerPickupMinor: 0, nextDayCashMinor: 6_000, note: '',
    }
    assert.deepEqual(await closeCashDay(input, at(16)), { status: 'saved' })
    const closing = await getCashClosingForReport(filter, market, at(17), morning.dayClosing)
    assert(closing?.closing)
    keep('cash-closings', closing.closing)
    assert.equal(closing.needsReview, null)
    const allocation = cashForTomorrowAllocation(evening, closing.closing.nextDayCashMinor)
    assert.deepEqual(results(allocation), [34_500, 30_500, 44_500])
    const preview = {
      available: total.dayClosing,
      eveningOnly: cashBalanceSectionTotals(evening).total,
      closingReserve: { change: 2_000, confirmed: { cashMinor: 46_500, bankMinor: 2_000 } },
    }
    assert.deepEqual(projectCashMovement(preview, { cashMinor: -1_000, bankMinor: 1_000 }), {
      balances: { cashMinor: 45_500, bankMinor: 3_000 },
      evening: { cashMinor: 31_500, bankMinor: 1_000 },
    })
    assert.deepEqual(projectCashMovement(preview, { cashMinor: 0, bankMinor: 0 }).evening,
      cashBalanceSectionTotals(evening, allocation).total)
    assert.deepEqual(cashDrawerFigures(total, copy, allocation).cash.map(({ value }) => value), [4_000, 43_500, 43_500, 3_000, 40_500])
    const drawer = renderToStaticMarkup(createElement(CashDrawerSummary, {
      report: evening, allocation, nextDayCash: closing.closing.nextDayCashMinor, dictionary, money: String, excludeVat: true,
    }))
    assert.match(drawer, /Cash carried \(excl\. starting\)[\s\S]*10000[\s\S]*Starting cash for tomorrow[\s\S]*6000/)
    assert.match(drawer, /Starting cash<\/h3>[\s\S]*Cash sales received[\s\S]*Money out[\s\S]*Total cash \(incl\. starting\)[\s\S]*Cash remaining \(minus starting\)/)
    assert.match(drawer, /Evening cash \+ starting cash[\s\S]*Evening cash only[\s\S]*Total cash including Morning[\s\S]*44500/)

    const edit = { ...input, requestId: randomUUID(), revision: input.requestId, nextDayCashMinor: 38_000 }
    assert.deepEqual(await closeCashDay(edit, at(17)), { status: 'saved' })
    const edited = await getCashClosingForReport(filter, market, at(17), total.dayClosing)
    assert(edited?.closing)
    const split = cashForTomorrowAllocation(total, edited.closing.nextDayCashMinor)
    assert.equal(split?.morning.adjustment, 1_500)
    assert.equal(split?.evening?.adjustment, 32_500)
    assert.deepEqual(results(split), [4_000, 0, 12_500])
    for (const [cash, reserved, cashLeft, bank] of [
      [total, 34_000, 12_500, 2_000], [morning, 1_500, 12_500, 2_000], [evening, 32_500, 0, 0],
    ] as const) {
      const rows = cashBalanceRows(cash, copy, split)
      assert.deepEqual(rows.at(-2), { label: copy.setAsideForTomorrow, amounts: { cashMinor: -reserved, bankMinor: 0 }, signed: true })
      assert.deepEqual(rows.at(-1)?.amounts, { cashMinor: cashLeft, bankMinor: bank })
    }
    assert.equal(cashForTomorrowAllocation(total, 38_000, true), null)
    assert.deepEqual(total.activity.breakdown.expensesPaid, { cashMinor: -1_000, bankMinor: 0 })
    assert.deepEqual(total.balances?.closing, { cashMinor: 46_500, bankMinor: 2_000 })
    const business = await getBusinessReport(filter, 'en', false, at(17))
    const html = renderToStaticMarkup(createElement(CashSummaryDocument, {
      cash: total, closing: edited.closing, dictionary, locale: 'en', report: business,
    }))
    assert.match(html, /Starting cash[\s\S]*40\.00[\s\S]*Cash in[\s\S]*435\.00[\s\S]*Cash out[\s\S]*350\.00[\s\S]*Total cash \(excl\. starting\)[\s\S]*85\.00/)
    assert.match(html, /Starting bank balance[\s\S]*20\.00[\s\S]*Bank in[\s\S]*Bank out[\s\S]*Total bank \(excl\. starting\)/)
    assert.match(html, /Shift summary[\s\S]*<table[^>]*aria-label="Morning"[\s\S]*125\.00[\s\S]*<table[^>]*aria-label="Evening"[\s\S]*Evening only[\s\S]*125\.00/)
    assert.match(html, /How the balance is calculated[\s\S]*Set aside for tomorrow[\s\S]*340\.00[\s\S]*Cash and bank total[\s\S]*125\.00/)
    const printShift = (cash: typeof total) => renderToStaticMarkup(createElement(CashSummaryDocument, {
      cash, closing: edited.closing, dictionary, locale: 'en', report: business,
    }))
    const morningPrint = printShift(morning)
    assert.match(morningPrint, /Starting cash[\s\S]*Cash sales received[\s\S]*Money out[\s\S]*Total cash \(incl\. starting\)[\s\S]*Cash remaining \(minus starting\)/)
    assert.doesNotMatch(morningPrint, /Shift summary|Cash carryover|Cash for the next day|Gross sales|Daily cash closing/)
    const eveningPrint = printShift(evening)
    assert.match(eveningPrint, /Cash carryover[\s\S]*Cash carried \(excl\. starting\)[\s\S]*85\.00[\s\S]*Starting cash for tomorrow[\s\S]*380\.00/)
    assert.match(eveningPrint, /Evening cash \+ starting cash[\s\S]*Evening cash only[\s\S]*Total cash including Morning[\s\S]*125\.00/)
    assert.match(eveningPrint, /Starting bank balance[\s\S]*Bank sales received[\s\S]*Money out[\s\S]*Total bank \(incl\. starting\)[\s\S]*Bank remaining \(minus starting\)/)
    assert.doesNotMatch(eveningPrint, /Shift summary|Gross sales|Daily cash closing/)
    assert.equal(cashReportParams(filter, 'evening').get('shift'), 'evening')
    const nextDay = await getCashReport({ period: 'today' }, market, 1, at(24), undefined, 'evening')
    assert.equal(nextDay.view.shift, 'total')
    assert.deepEqual(nextDay.openingEditor.balances, { cashMinor: 38_000, bankMinor: 0 })
  })

  it('reconciles the SAR 5,115 example across the register, reports, dashboard and PDF', async () => {
    await updateShopSettings({
      countryCode: 'SA', businessAddress: 'Riyadh', sellerNameEnglish: 'Funding Fixture',
      sellerNameArabic: 'متجر الاختبار', vatNumber: '310000000000003',
    })
    const today = todayDateInput(market)
    const filter = { period: 'today' as const }
    await startCashTracking({ basis: 'startOfDay', cashMinor: 50_000, bankMinor: 0 })
    const product = keep('products', await createProduct({
      nameEnglish: 'Fixture', priceMinor: 200_000, priceIncludesVat: true, unitCostMinor: 0, vatCategory: 'standard',
    }))
    const sale = await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 200_000 }],
    }, { cashAccount: 'cash' })
    keep('invoices', sale.invoice)
    const person = keep('money-people', await createMoneyPerson({ name: 'Funding customer' }))
    const record = async (direction: 'owedToUs' | 'weOwe', originalAmountMinor: number) =>
      keep('money-accounts', await createMoneyAccount({
        idempotencyKey: randomUUID(), direction, kind: 'other', recordDate: today, personId: person.id, originalAmountMinor,
      }))
    const payment = { idempotencyKey: randomUUID(), paymentDate: today, paymentMethod: 'cash' as const }
    const receivable = await record('owedToUs', 30_000)
    keep('money-payments', await createMoneyPayment({ ...payment, accountId: receivable.id, amountMinor: 30_000 }))
    const category = keep('expense-categories', await createExpenseCategory('Funding costs'))
    const bill = {
      billDate: today, categoryId: category.id, vatMinor: 0, paymentStatus: 'paid' as const,
      paidAt: today, paymentMethod: 'cash' as const,
    }
    keep('expenses', await createVariableExpense({
      ...bill, idempotencyKey: randomUUID(), name: 'Operating expense', totalMinor: 10_000, registerMinor: 10_000,
    }))
    keep('expenses', await createVariableExpense({
      ...bill, idempotencyKey: randomUUID(), name: 'Trolley', affectsProfit: false, totalMinor: 1_500, registerMinor: 1_500,
    }))
    const supplier = await record('weOwe', 510_000)
    const mixed = { ...payment, idempotencyKey: randomUUID(), accountId: supplier.id, amountMinor: 500_000, registerMinor: 100_000 }
    await assert.rejects(createMoneyPayment({ ...mixed, registerMinor: 500_001 }), /register amount/)
    const paid = keep('money-payments', await createMoneyPayment(mixed))
    assert.equal((await createMoneyPayment(mixed)).id, paid.id)
    const now = new Date()
    const cash = await getCashReport(filter, market, 'all', now)
    assert.equal(cash.moneyOut.totalMinor, 511_500)
    assert.equal(cash.moneyOut.registerMinor, 111_500)
    assert.equal(cash.moneyOut.otherFundsMinor, 400_000)
    assert.equal(cash.moneyOut.profitExpensesMinor, 10_000)
    assert.equal(cash.moneyOut.otherExpensesMinor, 1_500)
    assert.equal(cash.moneyOut.recordPaymentsMinor, 500_000)
    assert.equal(cash.physical?.closing.cashMinor, 168_500)
    assert.equal(cash.balances?.closing.cashMinor, 168_500 - sale.invoice.vatMinor)
    const report = await getBusinessReport(filter, 'en', false, now)
    assert.equal(report.summary.expenseMinor, 10_000)
    assert.equal(report.summary.operatingProfitMinor, sale.invoice.subtotalMinor - 10_000)
    assert.equal(report.summary.moneyPaidMinor, 500_000)
    assert.deepEqual((await getSalesDashboard()).todayMoneyOut, cash.moneyOut)
    assert.deepEqual((await getReportSalesPayments(report)).moneyOut, cash.moneyOut)
    const week = { period: 'custom' as const, startDate: shiftCalendarDate(today, -6), endDate: today }
    assert.deepEqual((await getCashReport(week, market, 1, now)).moneyOut, cash.moneyOut)
    const html = renderToStaticMarkup(createElement(CashSummaryDocument, {
      cash, closing: null, dictionary: dictionaryForLocale('en'), locale: 'en', report,
    }))
    for (const value of ['5,115.00', '1,115.00', '4,000.00', 'Cash in hand (excl. VAT)', 'Cash profit']) assert(html.includes(value))
    assert.match(html, /By funding source[\s\S]*From register[\s\S]*Outside funds[\s\S]*By payment type/)
    assert.doesNotMatch(html, /Register cash|Other funds|Source and payment types show the same spending/)
    assert(!html.includes('Physical cash incl. VAT'))
    assert.equal(report.profitBySource.cashMinor, report.summary.operatingProfitMinor)
    const netCash = 168_500 - sale.invoice.vatMinor
    const saved = await closeCashDay({
      businessDate: today, requestId: randomUUID(), personalWithdrawal: true,
      expectedCashMinor: netCash, actualCashMinor: netCash, ownerPickupMinor: 5_000, note: '',
    })
    assert.equal(saved.status, 'saved')
    keep('cash-closings', { id: 'SA:' + today + ':net' })
    const closed = await getCashReport(filter, market, 1)
    assert.equal(closed.moneyOut.withdrawalsMinor, 5_000)
    assert.equal(closed.dayClosing?.cashMinor, netCash - 5_000)
    await updateMoneyEntry({
      kind: 'payment', accountId: supplier.id, id: paid.id, expectedUpdatedAt: paid.updatedAt,
      amountMinor: 500_000, registerMinor: 80_000, description: 'Corrected source',
    })
    const corrected = await getCashReport(filter, market, 1)
    assert.equal(corrected.moneyOut.totalMinor, 516_500)
    assert.equal(corrected.moneyOut.registerMinor, 96_500)
    assert.equal(corrected.dayClosing?.cashMinor, netCash - 5_000)
    const closing = await getCashClosingForReport(filter, market, new Date())
    assert.equal(closing?.closing?.expectedCashMinor, netCash + 20_000)
    assert.equal(closing?.needsReview, null)
    await voidMoneyPayment(paid.id, 'Duplicate')
    assert.equal((await getCashReport(filter, market, 1)).moneyOut.totalMinor, 16_500)
  })

  it('allocates split funding exactly, links an expense once and keeps excluded payments pending review', async () => {
    const today = todayDateInput(market)
    const person = keep('money-people', await createMoneyPerson({ name: 'Split fixture' }))
    const records = []
    for (const originalAmountMinor of [101, 202]) {
      records.push(
      keep('money-accounts', await createMoneyAccount({
        idempotencyKey: randomUUID(), kind: 'other', direction: 'weOwe', recordDate: today,
        personId: person.id, originalAmountMinor,
      })))
    }
    const split = {
      idempotencyKey: randomUUID(), paymentDate: today, paymentMethod: 'cash' as const, direction: 'weOwe' as const,
      personId: person.id, amountMinor: 300, registerMinor: 101,
      allocations: records.map((row, index) => ({ accountId: row.id, amountMinor: index ? 200 : 100 })),
    }
    const payments = await createSplitPayment({ ...split, affectsProfit: true, expectedEligibleMinor: 300 })
    for (const payment of payments) keep('money-payments', payment)
    assert.equal(payments.reduce((total, row) => total + (row.registerMinor ?? 0), 0), 101)
    assert.equal((await createSplitPayment({ ...split, affectsProfit: true, expectedEligibleMinor: 300 })).length, 2)
    const filter = { period: 'today' as const }
    const total = async () => (await getCashReport(filter, market, 1)).moneyOut
    assert.equal((await total()).totalMinor, 300)
    assert.equal((await getBusinessReport(filter)).summary.recordExpenseMinor, 300)
    const category = keep('expense-categories', await createExpenseCategory('Linked fixture'))
    const expense = keep('expenses', await createVariableExpense({
      idempotencyKey: randomUUID(), name: 'Linked', categoryId: category.id, totalMinor: 100, vatMinor: 0,
      paymentStatus: 'paid', paymentMethod: 'cash', paidAt: today, billDate: today,
      cashPaymentId: payments[0].id, registerMinor: payments[0].registerMinor ?? undefined,
    }))
    assert.equal((await total()).totalMinor, 300)
    assert.equal((await total()).profitExpensesMinor, 100)
    assert.equal((await total()).recordPaymentsMinor, 200)
    const business = await getBusinessReport(filter)
    assert.equal(business.summary.recordExpenseMinor, 200)
    assert.equal(business.summary.expenseMinor, 300)
    assert.equal(business.profitBySource.cashMinor, -101)
    assert.equal(business.profitBySource.otherMinor, -199)
    await voidExpense(expense.id, 'Unlink')
    await voidMoneyPayment(payments[0].id, 'Incorrect allocation')
    assert.equal((await total()).totalMinor, 0)
    assert.equal((await getBusinessReport(filter)).summary.recordExpenseMinor, 0)
    const old = keep('money-payments', await createMoneyPayment({
      accountId: records[0].id, paymentDate: today, paymentMethod: 'cash', amountMinor: 100,
      countInMoneyOut: false, idempotencyKey: randomUUID(),
    }))
    assert.equal((await total()).totalMinor, 0)
    const review = (await getFundingReview(filter, market, new Date())).find(({ id }) => id === old.id)
    assert(review)
    await confirmFunding(review)
    await assert.rejects(confirmFunding(review), /changed/)
    assert.equal((await total()).totalMinor, 100)
    assert.equal((await total()).outsideMinor, 100)
    assert.equal((await total()).registerMinor, 0)
  })

  it('captures paid amounts, updates linked records once, and reconciles both accounts', async () => {
    await updateShopSettings({
      businessAddress: 'Riyadh, Saudi Arabia',
      countryCode: 'SA',
      sellerNameArabic: 'متجر الاختبار',
      sellerNameEnglish: 'Cash Summary Fixture Shop',
      vatNumber: '310000000000003',
    })
    const profile = MARKET_PROFILES.SA
    const today = todayDateInput(profile)
    const product = keep('products', await createProduct({
      nameEnglish: 'Cash Summary fixture', priceMinor: 11_500, priceIncludesVat: true,
      unitCostMinor: 1_000, vatCategory: 'standard',
    }))
    const sale = () => ({
      idempotencyKey: randomUUID(), invoiceType: 'simplified' as const,
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    })
    const balance = async (cashMinor: number, bankMinor: number) => {
      assert.deepEqual(
        (await getCashReport({ period: 'all' }, market, 1)).balances?.closing,
        { cashMinor, bankMinor },
      )
    }
    keep('invoices', (await finalizeInvoiceWithSettlement(sale(), { cashAccount: 'cash' })).invoice)
    const opening = await startCashTracking({ basis: 'countNow', cashMinor: 10_000, bankMinor: 20_000 })
    assert(await isCountryLocked())
    assert.equal((await startCashTracking({ basis: 'startOfDay', cashMinor: 1, bankMinor: 1 })).effectiveAt, opening.effectiveAt)
    await balance(10_000, 20_000)
    assert.equal((await getCashReport({ period: 'today' }, market, 1)).activity.includesBeforeOpening, false)

    const input = sale()
    await assert.rejects(finalizeInvoiceWithSettlement(input), /Select Cash or Bank/)
    const paid = keep('invoices', (await finalizeInvoiceWithSettlement(input, { cashAccount: 'cash' })).invoice)
    assert.equal((await finalizeInvoiceWithSettlement(input, { cashAccount: 'bank' })).invoice.id, paid.id)
    await balance(20_000, 20_000)

    const person = keep('money-people', await createMoneyPerson({ name: 'Cash test person' }))
    const partialInput = sale()
    const settlement = {
      accountIdempotencyKey: randomUUID(), personId: person.id,
      initialPayment: { amountMinor: 2_000, idempotencyKey: randomUUID(), paymentMethod: 'cash' as const },
    }
    const partial = await finalizeInvoiceWithSettlement(partialInput, { salesChannel: 'serviceBoard' }, settlement)
    keep('invoices', partial.invoice)
    keep('money-accounts', partial.account!)
    keep('money-payments', partial.initialPayment!)
    const retried = await finalizeInvoiceWithSettlement(partialInput, {}, settlement)
    assert.equal(retried.initialPayment?.id, partial.initialPayment!.id)
    await balance(21_739, 20_000)

    const collected = await createMoneyPayment({
      accountId: partial.account!.id, amountMinor: 9_500, idempotencyKey: randomUUID(),
      paymentDate: today, paymentMethod: 'bank_transfer', bankName: 'Bank',
      transactionReference: 'CASH-TEST', transferDate: today, createReceiptVoucher: true,
    })
    const voucherId = typeof collected.receiptVoucher === 'string' ? collected.receiptVoucher : collected.receiptVoucher?.id
    keep('receipt-vouchers', { id: voucherId! })
    keep('money-payments', collected)
    await balance(21_739, 28_261)
    const report = await getBusinessReport({ period: 'today' })
    assert.equal(report.summary.grossSalesMinor, 34_500)
    assert.equal(report.summary.vatMinor, 4_500)
    assert.equal(report.summary.netSalesMinor, 30_000)

    const debt = keep('money-accounts', await createMoneyAccount({
      direction: 'owedToUs', invoiceId: paid.id, kind: 'unpaidInvoice',
      idempotencyKey: randomUUID(), personId: person.id, recordDate: today,
    }))
    await balance(11_739, 28_261)
    assert.equal((await getInvoicePaymentSummaries([paid])).get(paid.id)?.status, 'unpaid')
    await voidMoneyAccount(debt.id, 'The sale was paid')
    await balance(21_739, 28_261)
    assert.equal((await getInvoicePaymentSummaries([paid])).get(paid.id)?.status, 'paid')

    const category = keep('expense-categories', await createExpenseCategory('Cash test expenses'))
    const bill = {
      billDate: today, categoryId: category.id, idempotencyKey: randomUUID(), name: 'A paid bill',
      totalMinor: 500, vatMinor: 0, paymentStatus: 'unpaid' as const,
    }
    const expense = keep('expenses', await createVariableExpense(bill))
    await balance(21_739, 28_261)
    assert.deepEqual((await getSalesDashboard()).todayPayments, {
      expensesMinor: 0, totalMinor: 0, byAccount: { cashMinor: 0, bankMinor: 0 },
    })
    await updateExpense(expense.id, { ...bill, paymentStatus: 'paid', paymentMethod: 'cash', paidAt: today })
    await balance(21_239, 28_261)
    await updateExpense(expense.id, {
      ...bill, totalMinor: 800, paymentStatus: 'paid', paymentMethod: 'bank', paidAt: today,
    })
    await balance(21_739, 27_461)
    await voidExpense(expense.id, 'Duplicate bill')
    await balance(21_739, 28_261)

    const supplier = keep('money-accounts', await createMoneyAccount({
      direction: 'weOwe', kind: 'supplierCredit', idempotencyKey: randomUUID(),
      personId: person.id, recordDate: today, originalAmountMinor: 1_000,
    }))
    const paidSupplier = keep('money-payments', await createMoneyPayment({
      accountId: supplier.id, amountMinor: 1_000, idempotencyKey: randomUUID(),
      paymentDate: today, paymentMethod: 'cash',
    }))
    const paymentReport = await getCashReport({ period: 'today' }, profile, 1)
    assert.deepEqual(paymentReport.activity.breakdown.moneyPaidToPeople, { cashMinor: -1_000, bankMinor: 0 })
    assert.deepEqual(paymentReport.balances?.breakdown.moneyPaidToPeople, paymentReport.activity.breakdown.moneyPaidToPeople)
    assert.deepEqual(paymentReport.activity.breakdown.otherOut, { cashMinor: 0, bankMinor: 0 })
    const reportPayments = () => getReportSalesPayments({
      filter: { period: 'today', employeeId: randomUUID() }, market: profile, generatedAt: new Date(Date.now() + 1).toISOString(),
    })
    assert.deepEqual((await reportPayments()).cash, {
      salesMinor: 21_739, expensesMinor: 0, peopleMinor: 1_000, paidMinor: 1_000, remainingMinor: 20_739,
    })
    const match = { date: today, method: 'cash' as const, amountMinor: 1_000 }
    const available = await getExpenseCashLinks(profile, match)
    assert.ok(available.some(({ id }) => id === paidSupplier.id))
    assert.deepEqual(await getExpenseCashLinks(profile, { ...match, method: 'bank' }), [])
    assert.deepEqual(await getExpenseCashLinks(profile, { ...match, amountMinor: 999 }), [])
    const linked = keep('expenses', await createVariableExpense({
      ...bill, idempotencyKey: randomUUID(), totalMinor: 1_000, paymentMethod: 'cash',
      paymentStatus: 'paid', paidAt: today, cashPaymentId: paidSupplier.id,
    }))
    await balance(20_739, 28_261)
    assert.equal((await getExpenseCashLinks(profile)).find(({ id }) => id === paidSupplier.id)?.claimedBy, linked.id)
    assert.deepEqual(await getExpenseCashLinks(profile, match), [])
    const expenseReport = await getCashReport({ period: 'today' }, profile, 1)
    assert.deepEqual(expenseReport.balances?.breakdown.expensesPaid, { cashMinor: -1_000, bankMinor: 0 })
    assert.deepEqual(expenseReport.activity.breakdown.expensesPaid, expenseReport.balances?.breakdown.expensesPaid)
    assert.deepEqual(expenseReport.activity.breakdown.moneyPaidToPeople, { cashMinor: 0, bankMinor: 0 })
    assert.deepEqual((await getSalesDashboard()).todayPayments, {
      expensesMinor: 1_000, totalMinor: 1_000, byAccount: { cashMinor: 1_000, bankMinor: 0 },
    })
    assert.deepEqual((await reportPayments()).cash, {
      salesMinor: 21_739, expensesMinor: 1_000, peopleMinor: 0, paidMinor: 1_000, remainingMinor: 20_739,
    })
    const figures = cashSummaryFigures(expenseReport, (await getBusinessReport({ period: 'today' })).summary,
      'today', dictionaryForLocale('en'), profile)
    assert.deepEqual(figures.productCosts.map(({ value }) => value), [3_000, 27_000])
    assert.deepEqual(figures.profit.map(({ value }) => value), [27_000, 1_000, 26_000])
    assert.equal(figures.totalProfitExpenses, 4_000)
    const edit = { kind: 'payment' as const, accountId: supplier.id, id: paidSupplier.id, expectedUpdatedAt: paidSupplier.updatedAt,
      description: 'Paid supplier', amountMinor: 1_000 }
    await assert.rejects(updateMoneyEntry({ ...edit, amountMinor: 900 }), /linked document/)
    await updateMoneyEntry(edit)
    assert.deepEqual((await getCashReport({ period: 'today' }, profile, 1)).activity.net, expenseReport.activity.net)
    await assert.rejects(voidMoneyPayment(paidSupplier.id, 'Mistake'), /Unlink this payment/)
    await voidExpense(linked.id, 'Duplicate bill')
    await voidMoneyPayment(paidSupplier.id, 'Mistake')
    await balance(21_739, 28_261)

    const employee = keep('employees', await createEmployee({ name: 'Cash payout fixture' }))
    const payroll = { employeeId: employee.id, entryDate: today, amountMinor: 600, paymentMethod: 'cash' as const }
    const payout = keep('employee-payroll-entries', await createPayrollPayout({ ...payroll, idempotencyKey: randomUUID() }))
    await balance(21_139, 28_261)
    await updatePayrollEntry(payout.id, { ...payroll, paymentMethod: 'bank' })
    await balance(21_739, 27_661)

    const movement = { id: randomUUID(), date: today, account: 'cash' as const, note: 'Bank deposit' }
    const transfer = await recordCashMovement({ ...movement, kind: 'transfer', amountMinor: 1_500 })
    assert.equal((await recordCashMovement({ ...movement, kind: 'transfer', amountMinor: 1_500 })).id, transfer.id)
    await balance(20_239, 29_161)
    await recordCashMovement({ ...movement, id: randomUUID(), kind: 'reconcile', amountMinor: 20_139, note: 'Drawer count' })
    await balance(20_139, 29_161)

    const cash = (await getCashReport({ period: 'today' }, market, 1)).balances!
    assert.equal(cash.current, true)
    assert.deepEqual(cash.carried, { cashMinor: 0, bankMinor: 20_000 })
    assert.deepEqual(cash.breakdown.salesReceived, { cashMinor: 21_739, bankMinor: 8_261 })
    assert.deepEqual(cash.breakdown.payrollPaid, { cashMinor: 0, bankMinor: -600 })
    assert.deepEqual(cash.breakdown.transfers, { cashMinor: -1_500, bankMinor: 1_500 })
    assert.deepEqual(cash.breakdown.adjustments, { cashMinor: -100, bankMinor: 0 })
    const { moneyOut, register, ...salesPayments } = await reportPayments()
    assert(register)
    assert.equal(moneyOut.totalMinor, 600)
    assert.equal(moneyOut.bankMinor, 600)
    assert.equal(moneyOut.payrollMinor, 600)
    assert.equal(moneyOut.cashToBankMinor, 1_500)
    assert.deepEqual(salesPayments, {
      total: { salesMinor: 30_000, expensesMinor: 600, peopleMinor: 0, paidMinor: 600, remainingMinor: 29_400 },
      cash: { salesMinor: 21_739, expensesMinor: 0, peopleMinor: 0, paidMinor: 0, remainingMinor: 21_739 },
      bank: { salesMinor: 8_261, expensesMinor: 600, peopleMinor: 0, paidMinor: 600, remainingMinor: 7_661 },
    })
    assert.equal(cash.moneyIn.cashMinor - cash.moneyOut.cashMinor, 20_139)
    assert.equal(cash.moneyIn.bankMinor - cash.moneyOut.bankMinor, 9_161)
    const yesterday = await getCashReport({ period: 'yesterday' }, market, 1)
    assert.equal(yesterday.balances, null)

    const pendingSale = keep('invoices', (await finalizeInvoiceWithSettlement(
      sale(), { bankPending: true, cashAccount: 'bank' },
    )).invoice)
    assert.equal(pendingSale.cashAccount, 'bank')
    assert.equal(pendingSale.bankPending, true)
    await balance(20_139, 29_161)
    assert((await getCashSaleReview(profile)).pending.some(({ id }) => id === pendingSale.id))
    await confirmBankReceipt(pendingSale.id, today, 11_200)
    await confirmBankReceipt(pendingSale.id, today, 11_200)
    await balance(20_139, 38_900)
    assert.equal((await getCashSaleReview(profile)).pending.find(({ id }) => id === pendingSale.id)?.totalMinor, 300)
    const { activity, balances } = await getCashReport({ period: 'today' }, profile, 1)
    assert.deepEqual(activity.breakdown.salesReceived, { cashMinor: 21_739, bankMinor: 18_000 })
    assert.deepEqual(balances?.breakdown.salesReceived, activity.breakdown.salesReceived)
    assert.deepEqual(balances?.closing, { cashMinor: 20_139, bankMinor: 38_900 })
    assert.equal(activity.history.find((row) => row.note === pendingSale.invoiceNumber)?.bankMinor, 9_739)
    const nextDay = new Date(Date.parse(dateInputToISOString(today, profile)) + 86_400_000)
    const nextDayReport = await getCashReport({ period: 'today' }, profile, 1, nextDay)
    assert.deepEqual(nextDayReport.balances?.breakdown.salesReceived, { cashMinor: 0, bankMinor: 0 })
    assert.deepEqual(nextDayReport.balances?.carried, balances?.closing)
    assert.deepEqual(nextDayReport.balances?.closing, balances?.closing)
    const month = await getCashReport({ period: 'month' }, profile, 1, nextDay)
    assert.equal(month.singleDay, false)
    assert.equal(cashBalanceActivity(month), month.activity)
    assert.deepEqual(month.openingEditor, {
      date: todayDateInput(profile, nextDay),
      balances: { cashMinor: 20_139, bankMinor: 38_900 },
    })
  })

  it('updates both closed days when a historical sale moves, preserving counted balances', async () => {
    const originalDate = '2025-05-01'
    const saleDate = '2025-05-02'
    const now = new Date('2025-05-03T12:00:00Z')
    const { invoice } = await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'sales',
      items: [{ descriptionEnglish: 'Past sale', descriptionArabic: 'خدمة', quantityMilliunits: 1000,
        unitPriceMinor: 1000, priceIncludesVat: false, vatCategory: 'standard' }],
    }, {
      entrySource: 'paperBackfill', issuedAt: new Date(dateInputToISOString(originalDate, market)),
      issuedAtPrecision: 'dateOnly', cashAccount: 'bank',
    })
    keep('invoices', invoice)
    const closing = async (date: string) => {
      const result = await getCashClosingForReport({ period: 'custom', startDate: date, endDate: date }, market, now)
      assert.ok(result?.closing)
      return result.closing
    }
    for (const businessDate of [originalDate, saleDate]) {
      const bank = businessDate === originalDate ? 1000 : 0
      await saveDailyCashOpening({ date: businessDate, cashMinor: 0, bankMinor: 0 })
      assert.deepEqual(await closeCashDay({
        businessDate, requestId: randomUUID(), expectedCashMinor: 0, actualCashMinor: 0, ownerPickupMinor: 0,
        expectedBankMinor: bank, actualBankMinor: bank, bankPickupMinor: 0, note: '',
      }, now), { status: 'saved' })
      keep('cash-closings', await closing(businessDate))
    }
    assert.equal(await correctHistoricalSaleDate({ invoiceId: invoice.id, originalDate, saleDate, paymentIds: [] }), undefined)
    const before = await closing(originalDate)
    const after = await closing(saleDate)
    assert.deepEqual([before.expectedBankMinor, before.actualBankMinor], [0, 1000])
    assert.deepEqual([after.expectedBankMinor, after.actualBankMinor], [1000, 0])
  })

  it('reviews late payments without changing the prior count, withdrawals, or Morning handover', async () => {
    const today = todayDateInput(market)
    const { nextDayStart } = getPeriodBounds(market)
    const filter = { period: 'today' } as const
    const closingReport = () => getCashClosingForReport(filter, market, new Date())
    await saveDailyCashOpening({ date: today, cashMinor: 2_000, bankMinor: 5_000 })
    assert.deepEqual(await closeCashDay({
      requestId: randomUUID(), businessDate: today, expectedCashMinor: 2_000, actualCashMinor: 1_900,
      expectedBankMinor: 5_000, actualBankMinor: 5_000, ownerPickupMinor: 500, bankPickupMinor: 1_000,
      nextDayCashMinor: 1_000, note: 'Original count difference',
    }), { status: 'saved' })
    const original = (await closingReport())?.closing
    assert(original)
    keep('cash-closings', original)
    keep('cash-handovers', await startEveningShift(today))
    const shifts = () => getCashReport(filter, market, 'all', new Date(), undefined, 'total')
    const morning = (await shifts()).shiftSummaries?.morning
    assert.deepEqual(morning?.closing, { cashMinor: 1_400, bankMinor: 4_000 })

    const category = keep('expense-categories', await createExpenseCategory('Late expenses'))
    const bill = {
      billDate: today, categoryId: category.id, idempotencyKey: randomUUID(), name: 'Late bank expense',
      totalMinor: 700, vatMinor: 0,
    }
    const expense = keep('expenses', await createVariableExpense({ ...bill, paymentStatus: 'unpaid' }))
    const product = keep('products', await createProduct({
      nameEnglish: 'Late receipt fixture', priceMinor: 11_500, priceIncludesVat: true, vatCategory: 'standard',
    }))
    const sale = () => ({
      idempotencyKey: randomUUID(), invoiceType: 'simplified' as const,
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    })
    keep('invoices', (await finalizeInvoiceWithSettlement(sale(), { cashAccount: 'bank', bankPending: true })).invoice)
    const customer = keep('money-people', await createMoneyPerson({ name: 'Late unpaid sale customer' }))
    const unpaidSale = await finalizeInvoiceWithSettlement(sale(), { cashAccount: 'cash' }, {
      accountIdempotencyKey: randomUUID(), personId: customer.id,
    })
    keep('invoices', unpaidSale.invoice)
    keep('money-accounts', unpaidSale.account!)
    assert.equal((await closingReport())?.needsReview, null)

    keep('invoices', (await finalizeInvoiceWithSettlement(sale(), { cashAccount: 'cash' })).invoice)
    const paid = { ...bill, paymentStatus: 'paid', paymentMethod: 'bank', paidAt: today } as const
    await updateExpense(expense.id, paid)
    const pending = await closingReport()
    assert.deepEqual(pending?.closing, original)
    assert.deepEqual(pending?.needsReview, {
      expected: { cashMinor: 11_400, bankMinor: 3_300 }, confirmed: { cashMinor: 1_400, bankMinor: 4_000 },
    })
    assert.deepEqual((await getCashReport(filter, market, 1, nextDayStart)).balances?.carried,
      { cashMinor: 1_000, bankMinor: 0 })
    const cash = await shifts()
    const html = renderToStaticMarkup(createElement(CashSummaryDocument, {
      cash, closing: original, closingReview: pending?.needsReview, dictionary: dictionaryForLocale('en'), locale: 'en',
      report: await getBusinessReport(filter),
    }))
    assert.match(html, /Needs review[\s\S]*Expected balance[\s\S]*Last confirmed balance[\s\S]*114\.00/)

    const input = {
      businessDate: today, requestId: randomUUID(), revision: cashClosingReviewRevision(original),
      expectedCashMinor: 11_400, expectedBankMinor: 3_300,
      actualCashMinor: 11_350, actualBankMinor: 3_300, nextDayCashMinor: 2_000, note: 'Recounted at close',
    }
    await updateExpense(expense.id, { ...paid, totalMinor: 900 })
    assert.deepEqual(await confirmCashClosingReview(input), {
      status: 'drawerChanged', balances: { cashMinor: 11_400, bankMinor: 3_100 },
    })
    const reviewed = { ...input, expectedBankMinor: 3_100, actualBankMinor: 3_100 }
    assert.deepEqual(await confirmCashClosingReview({ ...reviewed, note: '' }), { status: 'reasonRequired' })
    assert.deepEqual(await confirmCashClosingReview(reviewed), { status: 'saved' })
    assert.deepEqual(await confirmCashClosingReview(reviewed), { status: 'saved' })
    const saved = await closingReport()
    assert.equal(saved?.needsReview, null)
    assert.equal(saved?.closing?.closedAt, original.closedAt)
    assert.equal(saved?.closing?.actualCashMinor, 1_900)
    assert.equal(saved?.closing?.review?.actualCashMinor, 11_350)
    assert.deepEqual((await shifts()).shiftSummaries?.morning, morning)
    assert.deepEqual((await shifts()).balances?.closing, { cashMinor: 11_350, bankMinor: 3_100 })
    assert.deepEqual((await shifts()).activity.breakdown.ownerPickup, { cashMinor: -500, bankMinor: -1_000 })
    assert.deepEqual((await shifts()).activity.breakdown.adjustments, { cashMinor: -150, bankMinor: 0 })
    assert.equal(await getPreviousClosingCash(todayDateInput(market, nextDayStart), market), 2_000)
    assert.deepEqual((await getCashReport(filter, market, 1, nextDayStart)).balances?.carried,
      { cashMinor: 2_000, bankMinor: 0 })
    assert.deepEqual(await confirmCashClosingReview({ ...reviewed, requestId: randomUUID() }), { status: 'closingChanged' })

    const source = `expense:${expense.id}`
    const posting = (await shifts()).activity.history.find(({ activeSource }) => activeSource === source)
    assert(posting?.canChangeShift)
    assert.deepEqual(await changeCashMovementShift({ movementId: posting.id, shift: 'morning' }), { status: 'saved' })
    assert.equal((await closingReport())?.needsReview, null)
    await updateExpense(expense.id, { ...paid, totalMinor: 950 })
    const updatedMorning = await getCashReport(filter, market, 'all', new Date(), undefined, 'morning')
    const updatedEvening = await getCashReport(filter, market, 'all', new Date(), undefined, 'evening')
    assert.deepEqual(updatedMorning.activity.breakdown.expensesPaid, { cashMinor: 0, bankMinor: -950 })
    assert.deepEqual(updatedEvening.activity.breakdown.expensesPaid, { cashMinor: 0, bankMinor: 0 })
    assert.equal(updatedMorning.activity.history.find(({ activeSource }) => activeSource === source)?.effectiveAt, posting.effectiveAt)
    assert.deepEqual(await changeCashMovementShift({ movementId: posting.id, shift: 'evening' }), { status: 'unavailable' })
    await voidExpense(expense.id, 'Move and edit fixture')
    assert.deepEqual((await getCashReport(filter, market, 'all', new Date(), undefined, 'morning')).activity.breakdown.expensesPaid,
      { cashMinor: 0, bankMinor: 0 })
  })

  it('corrects the original receipt method and preserves the invoice and counted closing balances', async () => {
    const product = keep('products', await createProduct({
      nameEnglish: 'Receipt method fixture', priceMinor: 11_500, priceIncludesVat: true, vatCategory: 'standard',
    }))
    const today = todayDateInput(market)
    await saveDailyCashOpening({ date: today, cashMinor: 300, bankMinor: 200 })
    const { invoice } = await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }, { cashAccount: 'bank', bankPending: true })
    keep('invoices', invoice)
    const db = await getPayload({ config })
    const issuedInvoice = await db.findByID({ collection: 'invoices', id: invoice.id, depth: 0 })

    assert.equal(await getInvoiceSaleReceipt(invoice.id), null)
    const summary = async () => (await getInvoicePaymentSummaries([invoice], { includeMethods: true })).get(invoice.id)!
    assert.equal((await summary()).bankPaymentPending, true)
    assert.equal((await getInvoicePaymentSummaries([invoice])).get(invoice.id)?.status, 'unpaid')
    await assert.rejects(correctSalePaymentMethod({
      invoiceId: invoice.id, receiptId: randomUUID(), account: 'cash',
    }), /no recorded Cash or Bank receipt/)
    await confirmBankReceipt(invoice.id, today, 4)
    const original = await getInvoiceSaleReceipt(invoice.id)
    assert(original)
    assert.equal(original.account, 'bank')
    assert.deepEqual((await summary()).methods, ['bank_transfer'])
    assert.equal((await summary()).bankPaymentPending, true)
    assert.equal(original.amountMinor, 4)
    assert.equal((await summary()).status, 'partial')
    assert.equal((await summary()).remainingMinor, 11_496)

    assert.deepEqual(await closeCashDay({
      requestId: randomUUID(), businessDate: today, expectedCashMinor: 300, actualCashMinor: 303, ownerPickupMinor: 0,
      expectedBankMinor: 203, actualBankMinor: 200, bankPickupMinor: 0, note: 'Cash receipt recorded in bank',
    }), { status: 'saved' })
    const filter = { period: 'custom', startDate: today, endDate: today } as const
    const initialClosing = (await getCashClosingForReport(filter, market, new Date()))?.closing
    assert(initialClosing)
    keep('cash-closings', initialClosing)

    const input = { invoiceId: invoice.id, receiptId: original.id, account: 'cash' as const }
    await correctSalePaymentMethod(input)
    await correctSalePaymentMethod(input)
    const corrected = await getInvoiceSaleReceipt(invoice.id)
    assert(corrected)
    assert.deepEqual(corrected, { ...original, id: corrected.id, account: 'cash' })
    assert.deepEqual((await summary()).methods, ['cash'])
    assert.notEqual(corrected.id, original.id)
    await assert.rejects(correctSalePaymentMethod({ ...input, account: 'bank' }), /payment has changed/)

    assert.deepEqual(await db.findByID({ collection: 'invoices', id: invoice.id, depth: 0 }), issuedInvoice)
    const { docs: entries } = await db.find({
      collection: 'cash-ledger', depth: 0, where: { source: { equals: `sale:${invoice.id}` } },
    })
    assert.equal(entries.length, 3)
    assert(entries.every(({ effectiveAt }) => effectiveAt === original.effectiveAt))
    const { activity, balances } = await getCashReport(filter, market, 'all')
    assert.deepEqual(activity.breakdown.salesReceived, { cashMinor: 3, bankMinor: 0 })
    assert.deepEqual(activity.breakdown.adjustments, { cashMinor: 0, bankMinor: 0 })
    assert.deepEqual(balances?.closing, { cashMinor: 303, bankMinor: 200 })
    const closing = (await getCashClosingForReport(filter, market, new Date()))?.closing
    assert.equal(closing?.expectedCashMinor, 303)
    assert.equal(closing?.actualCashMinor, 303)
    assert.equal(closing?.expectedBankMinor, 200)
    assert.equal(closing?.actualBankMinor, 200)
  })

  it('keeps pending bank sales open across dated deposits and records sales and VAT only once', async () => {
    const today = todayDateInput(market)
    const yesterday = shiftCalendarDate(today, -1)
    const product = keep('products', await createProduct({
      nameEnglish: 'Bank deposit fixture', priceMinor: 11_500, priceIncludesVat: true, vatCategory: 'standard',
    }))
    const { invoice } = await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }, { cashAccount: 'bank', bankPending: true, issuedAt: new Date(dateInputToISOString(yesterday, market)) })
    keep('invoices', invoice)
    const pending = async () => (await getCashSaleReview(market)).pending.find(({ id }) => id === invoice.id)
    const summary = async () => (await getInvoicePaymentSummaries([invoice], { includeMethods: true })).get(invoice.id)!
    const first = randomUUID()
    await confirmBankReceipt(invoice.id, yesterday, 4_000, first)
    await confirmBankReceipt(invoice.id, yesterday, 4_000, first)
    assert.equal((await pending())?.totalMinor, 7_500)
    assert.deepEqual(await summary(), {
      paidMinor: 4_000, remainingMinor: 7_500, status: 'partial', bankPaymentPending: true, methods: ['bank_transfer'],
    })
    await assert.rejects(confirmBankReceipt(invoice.id, today, 7_501, randomUUID()), /remaining balance/)
    await assert.rejects(confirmBankReceipt(invoice.id, today, 4_000, first), /already been recorded/)

    const second = randomUUID()
    await confirmBankReceipt(invoice.id, yesterday, 4_000, second)
    await confirmBankReceipt(invoice.id, today, 3_500, randomUUID())
    await confirmBankReceipt(invoice.id, yesterday, 4_000, second)
    assert.equal(await pending(), undefined)
    assert.deepEqual(await summary(), {
      paidMinor: 11_500, remainingMinor: 0, status: 'paid', bankPaymentPending: false, methods: ['bank_transfer'],
    })
    const [priorCash, currentCash, priorReport, currentReport] = await Promise.all([
      getCashReport({ period: 'yesterday' }, market, 'all'),
      getCashReport({ period: 'today' }, market, 'all'),
      getBusinessReport({ period: 'yesterday' }, 'en'),
      getBusinessReport({ period: 'today' }, 'en'),
    ])
    assert.equal(priorCash.activity.breakdown.salesReceived.bankMinor, 6_957)
    assert.equal(currentCash.activity.breakdown.salesReceived.bankMinor, 3_043)
    assert.equal(priorReport.summary.grossSalesMinor, 11_500)
    assert.equal(priorReport.summary.vatMinor, 1_500)
    assert.equal(currentReport.summary.grossSalesMinor, 0)
  })

  it('allocates invoice VAT across cash and bank payments on different days', async () => {
    const today = todayDateInput(market)
    const yesterday = toMarketDateInput(new Date(Date.parse(dateInputToISOString(today, market)) - 1), market)
    const product = keep('products', await createProduct({
      nameEnglish: 'VAT rounding fixture', priceMinor: 7, priceIncludesVat: true, vatCategory: 'standard',
    }))
    const person = keep('money-people', await createMoneyPerson({ name: 'VAT rounding customer' }))
    const sale = await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 7 }],
    }, { issuedAt: new Date(dateInputToISOString(yesterday, market)) }, {
      accountIdempotencyKey: randomUUID(), personId: person.id,
      initialPayment: { amountMinor: 2, idempotencyKey: randomUUID(), paymentMethod: 'cash' },
    })
    keep('invoices', sale.invoice)
    const accountId = keep('money-accounts', sale.account!).id
    keep('money-payments', sale.initialPayment!)
    assert.equal(sale.invoice.vatMinor, 1)

    keep('money-payments', await createMoneyPayment({
      accountId, amountMinor: 2, idempotencyKey: randomUUID(), paymentDate: today,
      paymentMethod: 'bank_transfer', bankName: 'Bank', transactionReference: 'VAT-ROUNDING', transferDate: today,
    }))
    keep('money-payments', await createMoneyPayment({
      accountId, amountMinor: 3, idempotencyKey: randomUUID(), paymentDate: today, paymentMethod: 'cash',
    }))

    const { activity } = await getCashReport({ period: 'today' }, market, 1)
    assert.deepEqual(activity.breakdown.salesReceived, { cashMinor: 3, bankMinor: 1 })
    assert.deepEqual((await getSalesDashboard()).todayReceipts, activity.breakdown.salesReceived)
    assert.deepEqual((await getCashReport({ period: 'yesterday' }, market, 1)).activity.breakdown.salesReceived,
      { cashMinor: 2, bankMinor: 0 })
  })

  it('counts only collected payments and does not deduct VAT again from a net invoice balance', async () => {
    const today = todayDateInput(market)
    await startCashTracking({ basis: 'startOfDay', cashMinor: 0, bankMinor: 0 })
    const product = keep('products', await createProduct({
      nameEnglish: 'Net collection fixture', priceMinor: 11_500, priceIncludesVat: true,
      unitCostMinor: 2_000, vatCategory: 'standard',
    }))
    const person = keep('money-people', await createMoneyPerson({ name: 'Net collection customer' }))
    const sale = await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }, {}, { accountIdempotencyKey: randomUUID(), personId: person.id, excludeInvoiceVat: true })
    assert(sale.account)
    keep('invoices', sale.invoice)
    const accountId = keep('money-accounts', sale.account).id

    const check = async (cashMinor: number, bankMinor: number, remainingMinor: number) => {
      const now = new Date(Date.now() + 1)
      const [cash, dashboard, report] = await Promise.all([
        getCashReport({ period: 'today' }, market, 1, now), getSalesDashboard(now),
        getBusinessReport({ period: 'today' }, 'en', false, now),
      ])
      assert.deepEqual(cash.activity.breakdown.salesReceived, { cashMinor, bankMinor })
      assert.deepEqual(cash.balances?.closing, { cashMinor, bankMinor })
      assert.deepEqual(dashboard.todayReceipts, { cashMinor, bankMinor })
      assert.equal(dashboard.moneyToReceiveMinor, remainingMinor)
      assert.equal(report.summary.grossSalesMinor, 11_500)
      assert.equal(report.summary.vatMinor, 1_500)
      assert.equal(report.summary.netSalesMinor, 10_000)
      assert.equal(report.summary.grossProfitMinor, 8_000)
    }
    await check(0, 0, 10_000)

    keep('money-payments', await createMoneyPayment({
      accountId, amountMinor: 2_500, idempotencyKey: randomUUID(), paymentDate: today, paymentMethod: 'cash',
    }))
    await check(2_500, 0, 7_500)

    const edit = { personId: person.id, kind: 'unpaidInvoice' as const, recordDate: today }
    await updateMoneyAccount(accountId, { ...edit, excludeInvoiceVat: false })
    await check(2_174, 0, 9_000)
    await updateMoneyAccount(accountId, { ...edit, excludeInvoiceVat: true })

    keep('money-payments', await createMoneyPayment({
      accountId, amountMinor: 7_500, idempotencyKey: randomUUID(), paymentDate: today,
      paymentMethod: 'bank_transfer', bankName: 'Bank', transactionReference: 'NET-COLLECTION', transferDate: today,
    }))
    await check(2_500, 7_500, 0)
  })

  it('adjusts the Checkout subtotal before VAT and keeps collections and receipts consistent', async () => {
    const product = keep('products', await createProduct({
      nameEnglish: 'Adjustable price fixture', priceMinor: 10_000, priceIncludesVat: false, vatCategory: 'standard',
    }))
    const items = [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 10_000 }]
    const input = { invoiceType: 'simplified' as const, items, adjustedSubtotalMinor: 9_000 }
    const invoice = keep('invoices', (await finalizeInvoiceWithSettlement({
      ...input, idempotencyKey: randomUUID(),
    }, { cashAccount: 'cash' })).invoice)
    assert.equal(invoice.items[0].unitPriceMinor, 10_000)
    assert.equal(invoice.items[0].totalMinor, 10_350)
    assert.equal(invoice.totalMinor, 10_350)
    assert.equal(invoice.subtotalMinor, 9_000)
    assert.equal(invoice.vatMinor, 1_350)
    const qr = decodeZatcaQr(invoice.qrPayload!)
    assert.equal(qr.total, '103.50')
    assert.equal(qr.vatTotal, '13.50')
    assert.equal((await getInvoiceSaleReceipt(invoice.id))?.amountMinor, 10_350)

    const person = keep('money-people', await createMoneyPerson({ name: 'Adjustment customer' }))
    const pendingInput = { ...input, idempotencyKey: randomUUID() }
    const settlement = {
      accountIdempotencyKey: randomUUID(), personId: person.id, excludeInvoiceVat: true,
      initialPayment: { amountMinor: 200, idempotencyKey: randomUUID(), paymentMethod: 'cash' as const },
    }
    const partial = await finalizeInvoiceWithSettlement(pendingInput, {}, settlement)
    assert(partial.account && partial.initialPayment)
    keep('invoices', partial.invoice)
    keep('money-accounts', partial.account)
    keep('money-payments', partial.initialPayment)
    assert.equal(partial.account.originalAmountMinor, 9_000)
    assert.equal((await getInvoicePaymentSummaries([partial.invoice])).get(partial.invoice.id)?.remainingMinor, 8_800)
    assert.equal((await finalizeInvoiceWithSettlement({
      ...pendingInput, adjustedSubtotalMinor: 9_500,
    }, {}, settlement)).invoice.totalMinor, 10_350)

    const cash = await getCashReport({ period: 'today' }, market, 1, new Date(Date.now() + 1))
    assert.deepEqual(cash.activity.breakdown.salesReceived, { cashMinor: 9_200, bankMinor: 0 })
  })

  it('includes early bank receipts in the first day’s zero opening balance calculation', async () => {
    const product = keep('products', await createProduct({
      nameEnglish: 'Before legacy count', priceMinor: 11_500, priceIncludesVat: true, vatCategory: 'standard',
    }))
    const paidSale = async (cashAccount: 'cash' | 'bank') => keep('invoices', (await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }, { cashAccount })).invoice)
    await paidSale('bank')
    await paidSale('cash')
    await startCashTracking({ basis: 'countNow', cashMinor: 10_000, bankMinor: 0 })
    await paidSale('bank')

    const { nextDayStart } = getPeriodBounds(market)
    const yesterday = await getCashReport({ period: 'yesterday' }, market, 1, nextDayStart)
    assert.deepEqual(yesterday.activity.breakdown.salesReceived, { cashMinor: 10_000, bankMinor: 20_000 })
    assert.deepEqual(yesterday.balances?.breakdown.salesReceived, yesterday.activity.breakdown.salesReceived)
    assert.deepEqual(yesterday.balances?.carried, { cashMinor: 0, bankMinor: 0 })
    assert.deepEqual(yesterday.balances?.closing, { cashMinor: 10_000, bankMinor: 20_000 })
  })

  it('shows sales and expenses before setup and includes them in a start-of-day opening', async () => {
    const today = todayDateInput(market)
    const product = keep('products', await createProduct({
      nameEnglish: 'Before opening sale', priceMinor: 11_500, priceIncludesVat: true,
      unitCostMinor: 1000, vatCategory: 'standard',
    }))
    const sale = () => ({
      idempotencyKey: randomUUID(), invoiceType: 'simplified' as const,
      items: [{ productId: product.id, quantityMilliunits: 1000, unitPriceMinor: 11_500 }],
    })
    const recorded = keep('invoices', (await finalizeInvoiceWithSettlement(sale(), { cashAccount: 'cash' })).invoice)
    assert.equal(recorded.cashAccount, 'cash')
    const legacy = keep('invoices', (await finalizeInvoiceWithSettlement(sale())).invoice)
    assert((await getCashSaleReview(market)).legacy.some(({ id }) => id === legacy.id))
    const category = keep('expense-categories', await createExpenseCategory('Before opening expense category'))
    keep('expenses', await createVariableExpense({
      billDate: today, categoryId: category.id, idempotencyKey: randomUUID(), name: 'Before opening expense',
      totalMinor: 1_000, vatMinor: 0, paidAt: today, paymentStatus: 'paid', paymentMethod: 'cash',
    }))
    const employee = keep('employees', await createEmployee({ name: 'Before opening payroll' }))
    keep('employee-payroll-entries', await createPayrollPayout({
      employeeId: employee.id, entryDate: today, amountMinor: 200, paymentMethod: 'bank', idempotencyKey: randomUUID(),
    }))
    const summary = () => getCashReport({ period: 'today' }, market, 1)
    const before = await summary()
    assert.equal(before.balances, null)
    assert.equal(await getCurrentCashBalances(), null)
    assert.deepEqual(openingBalanceRows(before, dictionaryForLocale('en')), [])
    assert.deepEqual(before.activity.net, { cashMinor: 9_000, bankMinor: -200 })
    assert.deepEqual(before.activity.breakdown.expensesPaid, { cashMinor: -1000, bankMinor: 0 })
    assert.deepEqual(before.activity.breakdown.payrollPaid, { cashMinor: 0, bankMinor: -200 })
    const dashboard = await getSalesDashboard()
    assert.deepEqual(dashboard.todayReceipts, { cashMinor: 10_000, bankMinor: 0 })
    assert.deepEqual(dashboard.todayPayments, {
      expensesMinor: 1_000, totalMinor: 1_200, byAccount: { cashMinor: 1_000, bankMinor: 200 },
    })

    const opening = await startCashTracking({ basis: 'startOfDay', cashMinor: 500, bankMinor: 800 })
    assert.equal(opening.effectiveAt, dateInputToISOString(today, market))
    await classifyCashSales([legacy.id], 'bank')
    await classifyCashSales([legacy.id], 'bank')
    assert(!(await getCashSaleReview(market)).legacy.some(({ id }) => id === legacy.id))
    const after = await summary()
    assert.deepEqual(after.balances?.closing, { cashMinor: 9_500, bankMinor: 10_600 })
  })

  it('records both account amounts together and distinguishes a blank balance from zero', async () => {
    await startCashTracking({ basis: 'startOfDay', cashMinor: 10_000, bankMinor: 5_000 })
    const next = () => ({ id: randomUUID(), date: todayDateInput(market), note: 'Both accounts' })
    const income = cashMovementSchema.parse({ ...next(), kind: 'income', cashMinor: 5_000, bankMinor: 2_000 })
    assert.deepEqual(cashMovementDeltas(income), { cashMinor: 5_000, bankMinor: 2_000 })
    const recorded = await recordCashMovement(income)
    assert.deepEqual({ cashMinor: recorded.cashMinor, bankMinor: recorded.bankMinor }, { cashMinor: 5_000, bankMinor: 2_000 })
    assert.equal((await recordCashMovement(income)).id, recorded.id)
    assert.deepEqual(await getCurrentCashBalances(), { cashMinor: 15_000, bankMinor: 7_000 })

    assert.equal(cashMovementSchema.safeParse({ ...next(), kind: 'outflow', cashMinor: -200, bankMinor: 600 }).success, false)
    assert.equal(cashMovementSchema.safeParse({ ...next(), kind: 'income' }).success, false)
    const outflow = cashMovementSchema.parse({ ...next(), kind: 'outflow', cashMinor: 2_000, bankMinor: 3_000 })
    assert.deepEqual(cashMovementDeltas(outflow), { cashMinor: -2_000, bankMinor: -3_000 })
    const transfer = cashMovementSchema.parse({ ...next(), kind: 'transfer', account: 'bank', amountMinor: 7_001 })
    const transferChanges = cashMovementDeltas(transfer)
    assert.deepEqual(transferChanges, { cashMinor: 7_001, bankMinor: -7_001 })
    assert.equal(cashMovementExceedsBalance(transferChanges, { cashMinor: 15_000, bankMinor: 7_000 }), true)
    await recordCashMovement(outflow)
    assert.deepEqual(await getCurrentCashBalances(), { cashMinor: 13_000, bankMinor: 4_000 })

    const reconcile = cashMovementSchema.parse({ ...next(), kind: 'reconcile', cashMinor: 12_000, bankMinor: 0 })
    assert.deepEqual(cashMovementDeltas(reconcile, { cashMinor: 13_000, bankMinor: 4_000 }), { cashMinor: -1_000, bankMinor: -4_000 })
    await recordCashMovement(reconcile)
    assert.deepEqual(await getCurrentCashBalances(), { cashMinor: 12_000, bankMinor: 0 })
    await recordCashMovement(cashMovementSchema.parse({ ...next(), kind: 'reconcile', bankMinor: 800 }))
    assert.deepEqual(await getCurrentCashBalances(), { cashMinor: 12_000, bankMinor: 800 })
  })

  it('closes the VAT-exclusive SAR drawer once and records the correction and pickup separately', async () => {
    const today = todayDateInput(market)
    const { nextDayStart } = getPeriodBounds(market)
    await startCashTracking({ basis: 'startOfDay', cashMinor: 500, bankMinor: 10_000 })
    const product = keep('products', await createProduct({
      nameEnglish: 'Closing fixture', priceMinor: 11_500, priceIncludesVat: true, vatCategory: 'standard',
    }))
    const { invoice } = await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }, { cashAccount: 'cash' })
    keep('invoices', invoice)
    keep('cash-handovers', await startEveningShift(today))
    const input = {
      requestId: randomUUID(), businessDate: today, expectedCashMinor: 10_500,
      actualCashMinor: 10_300, ownerPickupMinor: 8_000, note: 'Drawer counted short by two riyals.',
    }
    assert.deepEqual(await closeCashDay({ ...input, businessDate: todayDateInput(market, nextDayStart) }), { status: 'dayChanged' })
    assert.deepEqual(await closeCashDay({ ...input, expectedCashMinor: 12_000 }),
      { status: 'drawerChanged', balances: { cashMinor: 10_500, bankMinor: 10_000 } })
    assert.deepEqual(await closeCashDay({ ...input, note: ' ' }), { status: 'reasonRequired' })
    await assert.rejects(closeCashDay({ ...input, ownerPickupMinor: 10_301 }))
    assert.deepEqual(await closeCashDay(input), { status: 'saved' })
    const saved = (await getCashClosingForReport({ period: 'yesterday' }, market, nextDayStart))?.closing
    assert(saved)
    keep('cash-closings', saved)
    assert.equal(saved.currencyCode, 'SAR')
    assert.equal(saved.timeZone, 'Asia/Riyadh')
    assert.equal(saved.expectedCashMinor, 10_500)
    assert.equal(saved.actualCashMinor, 10_300)
    assert.equal(saved.ownerPickupMinor, 8_000)
    assert.deepEqual(await closeCashDay(input, nextDayStart), { status: 'saved' })
    assert.deepEqual(await closeCashDay({ ...input, requestId: randomUUID() }), { status: 'alreadyClosed' })

    const closingDay = await getCashReport({ period: 'yesterday' }, market, 1, nextDayStart, undefined, 'total')
    assert.deepEqual(closingDay.balances?.closing, { cashMinor: 2_300, bankMinor: 10_000 })
    assert.deepEqual(await getCurrentCashBalances(), closingDay.balances?.closing)
    const dictionary = dictionaryForLocale('en')
    const copy = dictionary.cashSummary
    assert.deepEqual(openingBalanceRows(closingDay, dictionary).map(({ values }) => values.map(({ value }) => value)),
      [[10_300, 500, 9_800], [10_000, 10_000, 0]])
    const drawerFigures = cashDrawerFigures(closingDay, copy)
    assert.deepEqual(drawerFigures.cash.map(({ value }) => value), [500, 10_000, 0, 200, 9_800])
    assert.deepEqual(drawerFigures.bank.map(({ value }) => value), [10_000, 0, 0, 0, 0])
    assert.equal(cashBalanceRows(closingDay, copy).at(-1)?.amounts.cashMinor, 10_300)
    assert.deepEqual(ownerWithdrawalSections(closingDay, copy).map(({ title, values }) => [title, ...values.map(({ value }) => value)]),
      [[copy.cashTakenByOwner, 8_000, 2_300]])
    assert.deepEqual(cashBusinessMoneyOut({
      moneyOut: closingDay.activity.moneyOut, ownerPickup: closingDay.activity.breakdown.ownerPickup,
    }), { cashMinor: 200, bankMinor: 0 })
    const evening = closingDay.shiftSummaries?.evening
    assert(evening)
    assert.deepEqual(cashBusinessMoneyOut(evening), { cashMinor: 200, bankMinor: 0 })
    assert.deepEqual(closingDay.activity.breakdown.adjustments, { cashMinor: -200, bankMinor: 0 })
    assert.deepEqual(closingDay.activity.breakdown.ownerPickup, { cashMinor: -8_000, bankMinor: 0 })
    assert.equal(closingDay.activity.history.filter(({ kind }) => kind === 'ownerPickup').length, 1)
    assert.equal(closingDay.activity.history.filter(({ kind }) => kind === 'reconcile').length, 1)
    assert.equal((await getBusinessReport({ period: 'today' })).summary.grossSalesMinor, invoice.totalMinor)

    await recordCashMovement({ id: randomUUID(), kind: 'income', account: 'cash', date: today, amountMinor: 200, note: 'After closing' })
    const tomorrow = await getCashReport({ period: 'today' }, market, 1, nextDayStart)
    assert.deepEqual(tomorrow.balances?.carried, { cashMinor: 2_500, bankMinor: 10_000 })
    assert.deepEqual((await getCashClosingForReport({ period: 'custom', startDate: today, endDate: today }, market, nextDayStart))?.closing, saved)
    assert.equal(await getCashClosingForReport({ period: 'month' }, market, nextDayStart), null)
  })

  it('closes a missed Riyadh business day with one shift and uses its ending balances', async () => {
    const now = new Date()
    const { todayStart } = getPeriodBounds(market, now)
    const endOfYesterday = new Date(todayStart.getTime() - 1)
    const businessDate = todayDateInput(market, endOfYesterday)
    const filter = { period: 'yesterday' } as const
    await saveDailyCashOpening({ date: businessDate, cashMinor: 4_000, bankMinor: 0 })
    await recordCashMovement({
      id: randomUUID(), kind: 'income', date: businessDate, cashMinor: 30_500, bankMinor: 9_000, note: 'Daily cash fixture',
    })
    const cash = await getCashReport(filter, market, 'all', now, undefined, 'total')
    assert.equal(cash.view.handoverAt, null)
    assert.deepEqual(cash.balances?.closing, { cashMinor: 34_500, bankMinor: 9_000 })
    const report = await getCashClosingForReport(filter, market, now, cash.balances?.closing)
    assert(report)
    assert.equal(report.closing, null)
    const html = renderToStaticMarkup(createElement(CashClosingPanel, {
      report, allocation: null, balances: cash.balances?.closing, dictionary: dictionaryForLocale('en'),
      market, money: String, date: String, pastDayLabel: businessDate, onSaved: () => {},
    }))
    assert.match(html, /Closing pending[\s\S]*>Close day<\/button>/)

    const input = {
      requestId: randomUUID(), businessDate, expectedCashMinor: 34_500, actualCashMinor: 34_500,
      expectedBankMinor: 9_000, actualBankMinor: 9_000, ownerPickupMinor: 30_500,
      nextDayCashMinor: 4_000, note: '',
    }
    assert.deepEqual(await closeCashDay(input, now), { status: 'saved' })
    assert.deepEqual(await closeCashDay(input, now), { status: 'saved' })
    assert.deepEqual(await closeCashDay({ ...input, requestId: randomUUID() }, now), { status: 'alreadyClosed' })
    const saved = await getCashClosingForReport(filter, market, now)
    assert(saved?.closing)
    keep('cash-closings', saved.closing)
    assert.equal(saved.closing.closedAt, endOfYesterday.toISOString())
    assert.equal(saved.needsReview, null)
    assert.equal((await getCashReport(filter, market, 'all', now)).activity.history.find(({ kind }) => kind === 'ownerPickup')?.effectiveAt,
      endOfYesterday.toISOString())
    assert.deepEqual((await getCashReport({ period: 'today' }, market, 1, now)).openingEditor.balances,
      { cashMinor: 4_000, bankMinor: 0 })
  })

  it('edits opening balances, resets them at midnight, and closes using VAT-exclusive amounts', async () => {
    const today = todayDateInput(market)
    await saveDailyCashOpening({ date: today, cashMinor: 500, bankMinor: 2_000 })
    const product = keep('products', await createProduct({
      nameEnglish: 'Withdrawal VAT fixture', priceMinor: 11_500, priceIncludesVat: true, vatCategory: 'standard',
    }))
    keep('invoices', (await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }, { cashAccount: 'cash' })).invoice)
    await saveDailyCashOpening({ date: today, cashMinor: 0, bankMinor: 3_000 })
    assert.deepEqual(await getCashMovementBalances(market, today), { cashMinor: 10_000, bankMinor: 3_000 })
    const withdraw = { id: randomUUID(), kind: 'outflow' as const, date: today, note: '' }
    await assert.rejects(recordCashMovement({ ...withdraw, cashMinor: 11_500 }), /exceeds the available balance/)
    await recordCashMovement({ ...withdraw, cashMinor: 9_000 })
    assert.deepEqual(await getCashMovementBalances(market, today), { cashMinor: 1_000, bankMinor: 3_000 })

    const input = {
      requestId: randomUUID(), businessDate: today, expectedCashMinor: 1_000, actualCashMinor: 1_000,
      ownerPickupMinor: 1_000, expectedBankMinor: 3_000, actualBankMinor: 3_000, bankPickupMinor: 3_000, note: '',
    }
    assert.deepEqual(await closeCashDay(input), { status: 'saved' })
    assert.deepEqual(await closeCashDay(input), { status: 'saved' })
    const closing = (await getCashClosingForReport({ period: 'today' }, market, new Date()))?.closing
    assert(closing)
    keep('cash-closings', closing)
    assert.equal(closing.actualBankMinor, 3_000)
    assert.equal(closing.bankPickupMinor, 3_000)
    const report = await getCashReport({ period: 'custom', startDate: today, endDate: today }, market, 1)
    assert.equal(report.singleDay, true)
    assert.deepEqual(report.balances?.carried, { cashMinor: 0, bankMinor: 3_000 })
    assert.deepEqual(report.balances?.closing, { cashMinor: 0, bankMinor: 0 })
    assert.deepEqual(report.activity.breakdown.adjustments, { cashMinor: 0, bankMinor: 0 })

    // Even an amount left after closing belongs to the selected day.
    await recordCashMovement({ id: randomUUID(), kind: 'income', date: today, cashMinor: 200, bankMinor: 300, note: '' })
    assert.deepEqual(await getCurrentCashBalances(), { cashMinor: 200, bankMinor: 300 })
    const { nextDayStart, nextMonthStart } = getPeriodBounds(market)
    const tomorrow = await getCashReport({ period: 'today' }, market, 1, nextDayStart)
    assert.deepEqual(tomorrow.balances?.carried, { cashMinor: 0, bankMinor: 0 })
    assert.deepEqual(tomorrow.balances?.closing, { cashMinor: 0, bankMinor: 0 })
    const month = await getCashReport({ period: 'month' }, market, 1, nextDayStart)
    assert.equal(month.singleDay, false)
    const sameMonth = nextDayStart < nextMonthStart
    assert.deepEqual(month.activity.breakdown.salesReceived, { cashMinor: sameMonth ? 10_000 : 0, bankMinor: 0 })
    assert.deepEqual(month.balances?.breakdown.salesReceived, { cashMinor: 0, bankMinor: 0 })
    const priorMonth = await getCashReport({ period: 'previousMonth' }, market, 1, nextMonthStart)
    assert.deepEqual(priorMonth.activity.breakdown.salesReceived, { cashMinor: 10_000, bankMinor: 0 })
    const filter = {
      period: 'custom', startDate: today, endDate: todayDateInput(market, nextDayStart),
    } as const
    const dateRange = await getCashReport(filter, market, 1, nextDayStart)
    const dictionary = dictionaryForLocale('en')
    const copy = dictionary.cashSummary
    const expected = { cashMinor: 1_200, bankMinor: 300 }
    for (const period of [sameMonth ? month : priorMonth, dateRange]) {
      assert.equal(period.singleDay, false)
      assert.deepEqual(period.activity.moneyAdded, { cashMinor: 200, bankMinor: 300 })
      assert.deepEqual(cashBalanceSectionTotals(period), { opening: null, total: expected, label: 'netActivity' })
      const { moneyOut, breakdown } = cashBalanceActivity(period)
      assert.deepEqual(cashBusinessMoneyOut({ moneyOut, ownerPickup: breakdown.ownerPickup }), { cashMinor: 9_000, bankMinor: 0 })
      assert.deepEqual(cashBalanceRows(period, copy).at(-1), { label: copy.netActivity, amounts: expected, total: true })
      assert.deepEqual(openingBalanceRows(period, dictionary), [])
      assert.deepEqual(ownerWithdrawalSections(period, copy).map(({ values }) => values.map(({ value }) => value)), [[1_000], [3_000]])
    }
    const html = renderToStaticMarkup(createElement(CashSummaryDocument, {
      cash: dateRange, closing: null, dictionary, locale: 'en',
      report: await getBusinessReport(filter, 'en', false, nextDayStart),
    }))
    assert.match(html, /Sales and payments/)
    assert.match(html, /Money left from sales/)
    assert.match(html, /Money added<\/dt>[\s\S]*?5\.00<\/dd>[\s\S]*?Money added<\/dt>[\s\S]*?2\.00<\/dd>[\s\S]*?Money added<\/dt>[\s\S]*?3\.00<\/dd>/)
    assert.doesNotMatch(html, />Cash change after opening</)
  })

  it('prints a selected date with the closing and every cash movement across pages', async () => {
    const payload = await getPayload({ config })
    const today = todayDateInput(market)
    const opening = await startCashTracking({ basis: 'startOfDay', cashMinor: 400, bankMinor: 300 })
    for (let number = 1; number <= 21; number++) {
      await payload.create({
        collection: 'cash-ledger',
        data: {
          kind: 'income', cashMinor: 100, bankMinor: number === 1 ? 75 : 0, effectiveAt: opening.effectiveAt,
          countryCode: market.countryCode, currencyCode: market.currencyCode, note: `Export movement ${number}`,
        },
      })
    }
    const result = await closeCashDay({
      requestId: randomUUID(), businessDate: today, expectedCashMinor: 2_500,
      actualCashMinor: 2_500, ownerPickupMinor: 2_200, note: 'End of day count',
    })
    assert.equal(result.status, 'saved')

    const filter = cashReportFilter(Object.fromEntries(cashReportParams({ period: 'custom', startDate: today, endDate: today })))
    assert.deepEqual(filter, { period: 'custom', startDate: today, endDate: today })
    const report = await getBusinessReport(filter)
    const now = new Date(report.generatedAt)
    const closing = (await getCashClosingForReport(filter, market, now))?.closing
    assert(closing)
    keep('cash-closings', closing)
    const paged = await getCashReport(filter, market, 1, now)
    const cash = await getCashReport(filter, market, 'all', now)
    assert.equal(paged.activity.history.length, 20)
    assert.equal(cash.activity.history.length, 22)
    assert.deepEqual(paged.activity.moneyAdded, { cashMinor: 2_100, bankMinor: 75 })
    assert.deepEqual(cash.balances?.closing, paged.balances?.closing)
    const dictionary = dictionaryForLocale('en')
    assert.deepEqual(openingBalanceRows(cash, dictionary).map(({ values }) => values.map(({ value }) => value)),
      [[2_500, 400, 2_100], [375, 300, 75]])

    const html = renderToStaticMarkup(createElement(CashSummaryDocument, {
      cash, closing, dictionary, locale: 'en', report,
    }))
    assert.match(html, /professional-report/)
    assert.match(html, /End of day count/)
    assert.match(html, /Profit after expenses/)
    assert.match(html, /Direct product costs/)
    assert.match(html, /Sales after product costs/)
    assert.match(html, /Cash change after opening/)
    assert.match(html, /Bank change after opening/)
    assert.match(html, /How the balance is calculated[\s\S]*Cash and bank total[\s\S]*Cash taken by owner[\s\S]*Cash left in drawer/)
    assert.doesNotMatch(html, /before owner (pickup|transfers)/i)
    assert.doesNotMatch(html, /Bank withdrawals/)
    assert.equal([...html.matchAll(/Export movement \d+/g)].length, 21)
  })

  it('keeps part of the drawer as the next day’s opening cash', async () => {
    const today = todayDateInput(market)
    const { nextDayStart } = getPeriodBounds(market)
    const closingTime = new Date(nextDayStart.getTime() - 1)
    await saveDailyCashOpening({ date: today, cashMinor: 50_000, bankMinor: 10_000 })
    const input = {
      requestId: randomUUID(), businessDate: today,
      expectedCashMinor: 50_000, actualCashMinor: 50_000, ownerPickupMinor: 45_000,
      nextDayCashMinor: 5_000, note: '',
    }
    await assert.rejects(closeCashDay({ ...input, nextDayCashMinor: 5_001 }, closingTime))
    assert.deepEqual(await closeCashDay(input, closingTime), { status: 'saved' })
    assert.deepEqual(await closeCashDay(input, nextDayStart), { status: 'saved' })

    const yesterday = await getCashReport({ period: 'yesterday' }, market, 'all', nextDayStart, undefined, 'total')
    assert.deepEqual(yesterday.balances?.closing, { cashMinor: 5_000, bankMinor: 10_000 })
    assert.deepEqual(yesterday.balances?.moneyOut, { cashMinor: 45_000, bankMinor: 0 })
    assert.equal(yesterday.activity.history.length, 1)
    const tomorrow = await getCashReport({ period: 'today' }, market, 'all', nextDayStart)
    assert.deepEqual(tomorrow.openingEditor.balances, { cashMinor: 5_000, bankMinor: 0 })
    assert.deepEqual(tomorrow.balances?.closing, { cashMinor: 5_000, bankMinor: 0 })
    assert.equal(tomorrow.activity.history.length, 0)

    const closing = (await getCashClosingForReport({ period: 'yesterday' }, market, nextDayStart))?.closing
    assert(closing)
    keep('cash-closings', closing)
    assert.equal(closing.nextDayCashMinor, 5_000)
    const nextDate = todayDateInput(market, nextDayStart)
    assert.equal(await getPreviousClosingCash(nextDate, market), 5_000)
    const report = await getBusinessReport({ period: 'today' })
    const html = renderToStaticMarkup(createElement(CashSummaryDocument, {
      cash: yesterday, closing, dictionary: dictionaryForLocale('en'), locale: 'en', report,
    }))
    assert.match(html, /Daily cash closing[\s\S]*Cash for the next day[\s\S]*Starting cash released/)

    const edit = {
      ...input, requestId: randomUUID(), revision: closing.requestId,
      actualCashMinor: 49_000, ownerPickupMinor: 42_000, nextDayCashMinor: 7_000,
      expectedBankMinor: 10_000, actualBankMinor: 10_000, bankPickupMinor: 9_000,
      note: 'Corrected counted cash.',
    }
    assert.deepEqual(await closeCashDay({ ...edit, note: '' }, nextDayStart), { status: 'reasonRequired' })
    assert.deepEqual(await closeCashDay(edit, nextDayStart), { status: 'saved' })
    assert.deepEqual(await closeCashDay(edit, nextDayStart), { status: 'saved' })
    assert.deepEqual(await closeCashDay({ ...edit, requestId: randomUUID() }, nextDayStart), { status: 'closingChanged' })

    const corrected = await getCashReport({ period: 'yesterday' }, market, 'all', nextDayStart)
    assert.deepEqual(corrected.balances?.closing, { cashMinor: 7_000, bankMinor: 1_000 })
    assert.deepEqual(corrected.activity.breakdown.ownerPickup, { cashMinor: -42_000, bankMinor: -9_000 })
    assert.deepEqual(cashBalanceRows(corrected, dictionaryForLocale('en').cashSummary).at(-1)?.amounts,
      { cashMinor: 49_000, bankMinor: 10_000 })
    assert.deepEqual(corrected.activity.breakdown.adjustments, { cashMinor: -1_000, bankMinor: 0 })
    assert.equal(corrected.activity.history.length, 2)
    const nextOpening = await getCashReport({ period: 'today' }, market, 1, nextDayStart)
    assert.deepEqual(nextOpening.balances?.carried, { cashMinor: 7_000, bankMinor: 0 })
    const savedEdit = (await getCashClosingForReport({ period: 'yesterday' }, market, nextDayStart))?.closing
    assert.equal(savedEdit?.closedAt, closing.closedAt)
    assert.equal(savedEdit?.nextDayCashMinor, 7_000)

    const payload = await getPayload({ config })
    await payload.update({
      collection: 'cash-ledger', id: `opening:SA:${nextDate}`,
      data: { cashMinor: 9_000, bankMinor: 1_200, source: 'opening-snapshot:7000:0' },
    })
    assert.deepEqual(await closeCashDay({
      ...edit, requestId: randomUUID(), revision: edit.requestId, ownerPickupMinor: 41_000, nextDayCashMinor: 8_000,
    }, nextDayStart), { status: 'saved' })
    assert.equal(await getPreviousClosingCash(nextDate, market), 8_000)
    assert.deepEqual((await getCashReport({ period: 'today' }, market, 1, nextDayStart)).openingEditor.balances,
      { cashMinor: 9_000, bankMinor: 1_200 })
  })

  it('preserves a saved VAT-inclusive count when editing the withdrawal and displays net balances', async () => {
    const today = todayDateInput(market)
    await saveDailyCashOpening({ date: today, cashMinor: 0, bankMinor: 0 })
    const product = keep('products', await createProduct({
      nameEnglish: 'Recorded gross count', priceMinor: 11_500, priceIncludesVat: true, vatCategory: 'standard',
    }))
    keep('invoices', (await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }, { cashAccount: 'cash' })).invoice)
    const payload = await getPayload({ config })
    const original = keep('cash-closings', await payload.create({ collection: 'cash-closings', data: {
      id: `SA:${today}:net`, businessDate: today, closedAt: new Date().toISOString(), requestId: randomUUID(),
      countryCode: 'SA', currencyCode: 'SAR', timeZone: market.timeZone, physicalCount: true,
      expectedCashMinor: 11_500, actualCashMinor: 11_500, ownerPickupMinor: 0, expectedBankMinor: 0,
    } }))
    const input = {
      businessDate: today, requestId: randomUUID(), revision: cashClosingReviewRevision(original),
      expectedCashMinor: 11_500, actualCashMinor: 11_500, ownerPickupMinor: 11_500, note: '',
    }
    assert.deepEqual(await closeCashDay(input), { status: 'saved' })
    const filter = { period: 'today' } as const
    const cash = await getCashReport(filter, market, 'all')
    const saved = await getCashClosingForReport(filter, market, new Date(), cash.dayClosing, cash.physicalDayClosing)
    assert.equal(saved?.closing?.physicalCount, true)
    assert.equal(saved?.closing?.actualCashMinor, 11_500)
    assert.equal(saved?.needsReview, null)
    assert.equal(cash.physicalDayClosing?.cashMinor, 0)
    assert.equal(cash.dayClosing?.cashMinor, 0)
    const html = renderToStaticMarkup(createElement(CashSummaryDocument, {
      cash, closing: saved?.closing ?? null, dictionary: dictionaryForLocale('en'), locale: 'en',
      report: await getBusinessReport(filter),
    }))
    assert.match(html, /This saved closing includes sales VAT/)
  })

  it('shows a legacy full withdrawal and closing at zero without a VAT adjustment row', async () => {
    const today = todayDateInput(market)
    await saveDailyCashOpening({ date: today, cashMinor: 0, bankMinor: 0 })
    const product = keep('products', await createProduct({
      nameEnglish: 'Legacy closing VAT fixture', priceMinor: 11_500, priceIncludesVat: true, vatCategory: 'standard',
    }))
    const { invoice } = await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }, { cashAccount: 'cash' })
    keep('invoices', invoice)
    const payload = await getPayload({ config })
    const closedAt = new Date().toISOString()
    const id = `SA:${today}`
    const requestId = randomUUID()
    const settings = { countryCode: 'SA', currencyCode: 'SAR' }
    keep('cash-closings', await payload.create({ collection: 'cash-closings', data: {
      ...settings, id, businessDate: today, closedAt, requestId, timeZone: market.timeZone,
      expectedCashMinor: 11_500, actualCashMinor: 11_500, ownerPickupMinor: 11_500,
    } }))
    await payload.create({ collection: 'cash-ledger', data: {
      ...settings, cashMinor: -11_500, bankMinor: 0, kind: 'ownerPickup',
      effectiveAt: closedAt, source: `ownerPickup:close:${id}`,
    } })

    const filter = { period: 'custom', startDate: today, endDate: today } as const
    const cash = await getCashReport(filter, market, 'all')
    assert.deepEqual(cash.balances?.closing, { cashMinor: 0, bankMinor: 0 })
    assert.deepEqual(cash.balances?.moneyIn, { cashMinor: 10_000, bankMinor: 0 })
    assert.deepEqual(cash.balances?.moneyOut, { cashMinor: 10_000, bankMinor: 0 })
    assert.equal(cash.activity.history.find(({ kind }) => kind === 'ownerPickup')?.cashMinor, -10_000)
    const closing = (await getCashClosingForReport(filter, market, new Date()))?.closing
    assert.equal(closing?.expectedCashMinor, 10_000)
    assert.equal(closing?.ownerPickupMinor, 10_000)
    const report = await getBusinessReport(filter)
    assert.equal(report.summary.vatMinor, 1_500)
    const html = renderToStaticMarkup(createElement(CashSummaryDocument, {
      cash, closing: closing ?? null, dictionary: dictionaryForLocale('en'), locale: 'en', report,
    }))
    assert.doesNotMatch(html, /Recorded balances|Sales VAT withdrawn/)

    const latePosting = await payload.create({ collection: 'cash-ledger', data: {
      ...settings, cashMinor: 1_000, bankMinor: 0, kind: 'income', effectiveAt: closedAt,
    } })
    const needsReview = (await getCashClosingForReport(filter, market, new Date()))?.needsReview
    assert.deepEqual(needsReview, {
      expected: { cashMinor: 1_000, bankMinor: 0 }, confirmed: { cashMinor: 0, bankMinor: 0 },
    })
    assert.deepEqual((await getCashReport(filter, market, 'all')).activity.breakdown.ownerPickup,
      { cashMinor: -10_000, bankMinor: 0 })
    await payload.delete({ collection: 'cash-ledger', id: latePosting.id })

    assert.deepEqual(await closeCashDay({
      requestId, businessDate: today, expectedCashMinor: 0, actualCashMinor: 0, ownerPickupMinor: 0, note: '',
    }), { status: 'saved' })

    await saveDailyCashOpening({ date: today, cashMinor: 1_000, bankMinor: 0 })
    const edited = await getCashReport(filter, market, 'all')
    assert.deepEqual(edited.balances?.moneyOut, cash.balances?.moneyOut)
    assert.deepEqual(edited.balances?.closing, { cashMinor: 1_000, bankMinor: 0 })
    assert.equal(edited.activity.history.length, cash.activity.history.length)
    const oldClosing = (await getCashClosingForReport(filter, market, new Date()))?.closing
    assert(oldClosing)
    const editRequest = randomUUID()
    assert.deepEqual(await closeCashDay({
      requestId: editRequest, revision: oldClosing.requestId, businessDate: today,
      actualCashMinor: oldClosing.actualCashMinor, expectedCashMinor: oldClosing.expectedCashMinor,
      ownerPickupMinor: 8_000, note: '',
    }), { status: 'saved' })
    const afterClosingEdit = (await getCashClosingForReport(filter, market, new Date()))?.closing
    assert.equal(afterClosingEdit?.id, id)
    assert.equal(afterClosingEdit?.lastEditRequestId, editRequest)
    assert.equal(afterClosingEdit?.ownerPickupMinor, 8_000)
  })

  it('preserves the net amount of an older withdrawal when a daily opening is added afterward', async () => {
    const today = todayDateInput(market)
    const dayStart = dateInputToISOString(today, market)
    const priorDay = new Date(Date.parse(dayStart) - 1).toISOString()
    const payload = await getPayload({ config })
    const opening = await startCashTracking({ basis: 'startOfDay', cashMinor: 0, bankMinor: 0 })
    await payload.update({ collection: 'cash-ledger', id: opening.id, data: { effectiveAt: priorDay } })
    const product = keep('products', await createProduct({
      nameEnglish: 'Before daily opening VAT fixture', priceMinor: 11_500, priceIncludesVat: true, vatCategory: 'standard',
    }))
    const { invoice } = await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }, { cashAccount: 'cash' })
    keep('invoices', invoice)
    const sale = await payload.find({ collection: 'cash-ledger', limit: 1, where: { source: { equals: `sale:${invoice.id}` } } })
    await payload.update({ collection: 'cash-ledger', id: sale.docs[0].id, data: { effectiveAt: priorDay } })
    await payload.create({ collection: 'cash-ledger', data: {
      effectiveAt: new Date().toISOString(), countryCode: 'SA', currencyCode: 'SAR',
      kind: 'outflow', cashMinor: -11_500, bankMinor: 0,
    } })

    await saveDailyCashOpening({ date: today, cashMinor: 10_000, bankMinor: 0 })
    const after = await getCashReport({ period: 'today' }, market, 'all')
    assert.deepEqual(after.balances?.moneyOut, { cashMinor: 10_000, bankMinor: 0 })
    assert.deepEqual(after.balances?.closing, { cashMinor: 0, bankMinor: 0 })
    assert.equal(after.activity.history.length, 1)
  })
})
