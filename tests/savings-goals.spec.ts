import config from '@payload-config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, describe, it } from 'node:test'
import { getPayload, type Payload } from 'payload'

import { shiftCalendarDate, todayDateInput } from '@/lib/calendar'
import { MARKET_PROFILES } from '@/lib/market'
import { allocateSavings, allocateSavingsSuggestions, getGoalProgress, getSavingsPace, savingsDailyFunds } from '@/lib/savings-goals'
import type { SavingsEntry, SavingsGoal } from '@/payload-types'
import { createEmployee } from '@/services/employees'
import { confirmExpenseOccurrence, createExpenseCategory, createExpenseTemplate, updateExpense } from '@/services/expenses'
import { createMoneyAccount, createMoneyPayment, createMoneyPerson, voidMoneyPayment } from '@/services/money'
import { createMonthlySalary, createPayrollPayout, saveCompensationPlan, updatePayrollEntry } from '@/services/payroll'
import { createProduct } from '@/services/products'
import { finalizeInvoiceWithSettlement } from '@/services/sale-settlement'
import {
  closeSavingsGoal, createSavingsGoal, editSavingsGoal, getSavingsDashboard, getSavingsGoalSource,
  getSavingsHistory, recordSavingsAdjustment,
} from '@/services/savings-goals'
import { getShopSettings, updateShopSettings } from '@/services/settings'

const market = MARKET_PROFILES.SA
const day = '2026-12-16'

it('splits limited savings without rounding cents away or exceeding the budget', () => {
  assert.deepEqual(allocateSavings([{ id: 'rent', amountMinor: 60 }, { id: 'salary', amountMinor: 40 }], 50),
    new Map([['rent', 30], ['salary', 20]]))
  assert.deepEqual(allocateSavings([{ id: 'a', amountMinor: 50 }, { id: 'b', amountMinor: 50 }], 1),
    new Map([['a', 1], ['b', 0]]))
  assert.equal(allocateSavings([{ id: 'a', amountMinor: 50 }], 0).get('a'), 0)
})

it('suggests the entire unreserved budget after covering the daily targets', () => {
  const rent = {
    goal: { id: 'rent', startsOn: day, dueOn: day },
    status: 'active' as const, savedMinor: 0, savedTodayMinor: 0, stillNeededMinor: 100,
  }
  const payroll = {
    goal: { id: 'payroll', startsOn: day, dueOn: shiftCalendarDate(day, 9) },
    status: 'active' as const, savedMinor: 0, savedTodayMinor: 0, stillNeededMinor: 900,
  }
  const upcoming = { ...payroll, goal: { ...payroll.goal, id: 'future' }, status: 'upcoming' as const }
  assert.deepEqual(allocateSavingsSuggestions([rent, payroll, upcoming], 200, day), new Map([['rent', 100], ['payroll', 100]]))
  assert.deepEqual(allocateSavingsSuggestions([rent, payroll], 95, day), new Map([['rent', 50], ['payroll', 45]]))
  assert.deepEqual(allocateSavingsSuggestions([rent, payroll], 1_050, day), new Map([['rent', 100], ['payroll', 900]]))

  const confirmed = { ...payroll, stillNeededMinor: 800, savedMinor: 100, savedTodayMinor: 100 }
  assert.deepEqual(allocateSavingsSuggestions([rent, confirmed], 200, day), new Map([['rent', 100], ['payroll', 0]]))
  const manualExtra = { ...payroll, stillNeededMinor: 750, savedMinor: 150, savedTodayMinor: 150 }
  assert.deepEqual(allocateSavingsSuggestions([rent, manualExtra], 200, day), new Map([['rent', 50]]))
})

it('uses the start date and deadline to catch up goals before prioritizing later deadlines', () => {
  const near = {
    goal: { id: 'near', startsOn: day, dueOn: shiftCalendarDate(day, 9) },
    status: 'active' as const, savedMinor: 0, savedTodayMinor: 0, stillNeededMinor: 1_000,
  }
  const far = { ...near, goal: { id: 'far', startsOn: day, dueOn: shiftCalendarDate(day, 19) } }
  assert.deepEqual(allocateSavingsSuggestions([near, far], 250, day), new Map([['near', 100], ['far', 150]]))

  const behind = { ...near, goal: { ...near.goal, startsOn: shiftCalendarDate(day, -9) } }
  assert.deepEqual(allocateSavingsSuggestions([behind, far], 250, day), new Map([['near', 200], ['far', 50]]))
  const caughtUp = { ...behind, savedMinor: 500, stillNeededMinor: 500 }
  assert.deepEqual(allocateSavingsSuggestions([caughtUp, far], 250, day), new Map([['near', 50], ['far', 200]]))
})

it('keeps transfers and opening cash out of goal funds and counts refunds, expenses and withdrawals', () => {
  const zero = { cashMinor: 0, bankMinor: 0 }
  assert.deepEqual(savingsDailyFunds({
    salesReceived: { cashMinor: 1_000, bankMinor: 1_000 }, expensesPaid: { cashMinor: -200, bankMinor: 0 },
    refundsPaid: { cashMinor: 0, bankMinor: -100 }, ownerPickup: { cashMinor: 0, bankMinor: -50 },
    otherOut: { cashMinor: -50, bankMinor: 0 }, salesPaymentAdjustments: { cashMinor: 0, bankMinor: 10 },
    payrollPaid: zero, moneyPaidToPeople: zero, stockPurchasesPaid: zero,
  }), { salesReceiptsMinor: 2_010, paidOutMinor: 400, availableMinor: 1_610 })
})

it('replays reservations and linked payment reversals using market business dates', () => {
  const goal: SavingsGoal = {
    id: 'goal', requestId: 'request', name: 'Rent', sourceKind: 'expense',
    startsOn: day, dueOn: '2026-12-20', countryCode: 'SA', currencyCode: 'SAR',
    currencyMinorUnitDigits: 2, timeZone: market.timeZone,
    createdAt: '2026-12-15T21:00:00.000Z', updatedAt: '2026-12-15T21:00:00.000Z',
  }
  const entry: SavingsEntry = {
    id: 'entry', goal: goal.id, requestId: 'request', businessDate: day, deltaMinor: 200,
    createdAt: '2026-12-15T21:01:00.000Z', updatedAt: '2026-12-15T21:01:00.000Z',
  }
  const source = { name: 'Rent', amountMinor: 900, payments: [{ id: 'pay', at: '2026-12-16T01:00:00.000Z', amountMinor: 100 }] }
  const view = getGoalProgress(goal, source, [entry], day, market)
  assert.equal(view.savedMinor, 100)
  assert.equal(view.stillNeededMinor, 800)
  assert.equal(view.usedForPaymentsMinor, 100)
  assert.deepEqual(getSavingsPace({ ...view, suggestedMinor: 150 }, day), {
    dailyNeededMinor: 160, daysAtSuggestedRate: 6,
  })
  assert.deepEqual(getSavingsPace(view, day), { dailyNeededMinor: 160, daysAtSuggestedRate: null })
  assert.equal(getSavingsPace(view, '2026-12-15').dailyNeededMinor, 160)
  assert.equal(getSavingsPace(view, '2026-12-21').dailyNeededMinor, 800)
  assert.equal(getSavingsPace({ ...view, stillNeededMinor: 0 }, day).daysAtSuggestedRate, 0)
  assert.equal(getGoalProgress(goal, { name: 'Rent', amountMinor: 1000 }, [entry], day, market).savedMinor, 200)
  assert.equal(getGoalProgress(goal, source, [entry], '2026-12-15', market).dailyTargetMinor, 0)
  assert.equal(getGoalProgress(goal, source, [entry], '2026-12-21', market).dailyTargetMinor, 800)
  assert.equal(todayDateInput(MARKET_PROFILES.BD, new Date('2026-12-15T18:01:00Z')), day)
})

describe('savings goals ledger and live imports', () => {
  let payload: Payload
  let pastCashEntries: Set<string>
  const cleanup: (() => Promise<unknown>)[] = []
  function track<T extends { id: string }>(collection: Parameters<Payload['delete']>[0]['collection'], doc: T) {
    cleanup.unshift(() => payload.delete({ collection, id: doc.id }))
    return doc
  }
  const dates = () => {
    const startsOn = todayDateInput(market)
    return { startsOn, dueOn: shiftCalendarDate(startsOn, 10), requestId: randomUUID() }
  }
  const reserve = (goal: SavingsGoal, deltaMinor: number) => recordSavingsAdjustment({
    goalId: goal.id, requestId: randomUUID(), businessDate: todayDateInput(market), deltaMinor, aboveBudgetConfirmed: true,
  })
  const progress = async (goal: SavingsGoal) => {
    const result = (await getSavingsDashboard()).goals.find((view) => view.goal.id === goal.id)
    assert.ok(result)
    return result
  }

  before(async () => {
    payload = await getPayload({ config })
    const { docs } = await payload.find({ collection: 'cash-ledger', depth: 0, pagination: false, select: { id: true } })
    pastCashEntries = new Set(docs.map(({ id }) => id))
    const settings = await getShopSettings()
    cleanup.push(() => payload.updateGlobal({ slug: 'shop-settings', data: settings }))
    await updateShopSettings({
      countryCode: 'SA', businessAddress: 'Riyadh', sellerNameArabic: 'سوق', sellerNameEnglish: 'Savings Test',
      vatNumber: '310000000000003', secondaryLanguage: 'ar',
    })
  })
  after(async () => {
    const goals = await payload.find({ collection: 'savings-goals', depth: 0, pagination: false })
    for (const goal of goals.docs) {
      await payload.delete({ collection: 'savings-entries', where: { goal: { equals: goal.id } } })
      await payload.delete({ collection: 'savings-goals', id: goal.id })
    }
    for (const remove of cleanup) await remove()
    const { docs } = await payload.find({ collection: 'cash-ledger', depth: 0, pagination: false, select: { id: true } })
    for (const { id } of docs) {
      if (!pastCashEntries.has(id)) await payload.delete({ collection: 'cash-ledger', id })
    }
  })

  it('uses net sale receipts and keeps retry-safe reserves and releases outside financial records', async () => {
    const old = await getSavingsDashboard()
    const product = track('products', await createProduct({
      nameEnglish: 'Savings service', priceMinor: 11_500, priceIncludesVat: true, vatCategory: 'standard',
    }))
    track('invoices', (await finalizeInvoiceWithSettlement({
      invoiceType: 'simplified', idempotencyKey: randomUUID(),
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }, { cashAccount: 'cash' })).invoice)
    const input = { ...dates(), sourceKind: 'custom' as const, name: 'Bike', targetMinor: 35_000 }
    const goal = await createSavingsGoal(input)
    assert.equal((await createSavingsGoal(input)).id, goal.id)
    const funds = (await getSavingsDashboard()).funds
    assert.equal(funds.salesReceiptsMinor - old.funds.salesReceiptsMinor, 10_000)
    const entry = {
      goalId: goal.id, businessDate: input.startsOn, requestId: randomUUID(), deltaMinor: 4_000, aboveBudgetConfirmed: true,
    }
    const saved = await recordSavingsAdjustment(entry)
    assert.equal((await recordSavingsAdjustment(entry)).id, saved.id)
    assert.equal((await progress(goal)).savedMinor, 4_000)
    assert.equal((await getSavingsDashboard()).funds.salesReceiptsMinor, funds.salesReceiptsMinor)
    assert.equal((await getSavingsDashboard()).funds.paidOutMinor, funds.paidOutMinor)
    await assert.rejects(reserve(goal, -4_001), /invalidAmount/)
    await reserve(goal, -1_000)
    assert.equal((await progress(goal)).stillNeededMinor, 32_000)
    assert.equal((await getSavingsHistory(goal.id, 1)).entries.length, 2)
    await closeSavingsGoal(goal.id)
    assert.equal((await progress(goal)).status, 'closed')
    assert.equal((await progress(goal)).savedMinor, 0)
  })

  it('updates a person goal from confirmed payments and restores reservations when a payment is voided', async () => {
    const person = track('money-people', await createMoneyPerson({ name: 'Supplier for savings' }))
    const date = dates()
    const account = track('money-accounts', await createMoneyAccount({
      recordDate: date.startsOn, idempotencyKey: randomUUID(), personId: person.id,
      originalAmountMinor: 35_000, direction: 'weOwe', kind: 'borrowedMoney',
    }))
    const goal = await createSavingsGoal({ ...date, sourceKind: 'person', sourceId: person.id })
    await assert.rejects(createSavingsGoal({ ...dates(), sourceKind: 'payable', sourceId: account.id }), /duplicateSource/)
    await reserve(goal, 20_000)
    const payment = track('money-payments', await createMoneyPayment({
      accountId: account.id, amountMinor: 10_000, idempotencyKey: randomUUID(), paymentDate: date.startsOn, paymentMethod: 'cash',
    }))
    const partial = await progress(goal)
    assert.equal(partial.owedMinor, 25_000)
    assert.equal(partial.savedMinor, 10_000)
    assert.equal(partial.stillNeededMinor, 15_000)
    await voidMoneyPayment(payment.id, 'Payment entered by mistake')
    assert.equal((await progress(goal)).savedMinor, 20_000)
    track('money-payments', await createMoneyPayment({
      accountId: account.id, amountMinor: 35_000, idempotencyKey: randomUUID(), paymentDate: date.startsOn, paymentMethod: 'cash',
    }))
    assert.equal((await progress(goal)).status, 'paid')
    assert.equal((await progress(goal)).savedMinor, 0)
    assert.equal((await progress(goal)).usedForPaymentsMinor, 20_000)
    await closeSavingsGoal(goal.id)
  })

  it('adds prior savings once on create and edit, outside today’s sales budget', async () => {
    const before = (await getSavingsDashboard()).funds
    const input = { ...dates(), sourceKind: 'custom' as const, name: 'Already saved for rent', targetMinor: 100_000, savedAlreadyMinor: 50_000 }
    const goal = await createSavingsGoal(input)
    assert.equal((await createSavingsGoal(input)).id, goal.id)
    const created = await progress(goal)
    assert.equal(created.savedMinor, 50_000)
    assert.equal(created.stillNeededMinor, 50_000)
    assert.equal(created.dailyTargetMinor, Math.ceil(50_000 / 11))
    assert.equal(created.savedTodayMinor, 0)
    const edit = { ...dates(), id: goal.id, name: goal.name, savedAlreadyMinor: 10_000, targetMinor: 100_000 }
    await editSavingsGoal(edit)
    await editSavingsGoal(edit)
    assert.equal((await progress(goal)).savedMinor, 60_000)
    assert.equal((await progress(goal)).stillNeededMinor, 40_000)
    assert.deepEqual((await getSavingsDashboard()).funds, before)
    assert.deepEqual((await getSavingsHistory(goal.id, 1)).entries.map((entry) => entry.priorSavings), [true, true])
    await assert.rejects(editSavingsGoal({ ...edit, requestId: randomUUID(), targetMinor: 59_999, savedAlreadyMinor: 0 }), /invalidAmount/)
    await editSavingsGoal({ ...edit, requestId: randomUUID(), targetMinor: 60_000, savedAlreadyMinor: 0 })
    assert.equal((await progress(goal)).status, 'funded')
    await closeSavingsGoal(goal.id)
  })

  it('counts payments and reversals toward a partial target without changing the source balance', async () => {
    const person = track('money-people', await createMoneyPerson({ name: 'Partial goal supplier' }))
    const date = dates()
    const account = track('money-accounts', await createMoneyAccount({
      recordDate: date.startsOn, idempotencyKey: randomUUID(), personId: person.id,
      originalAmountMinor: 100_000, direction: 'weOwe', kind: 'borrowedMoney',
    }))
    const pay = async (amountMinor: number) => track('money-payments', await createMoneyPayment({
      accountId: account.id, amountMinor, idempotencyKey: randomUUID(), paymentDate: date.startsOn, paymentMethod: 'cash',
    }))
    await pay(10_000)
    const input = { ...date, sourceKind: 'payable' as const, sourceId: account.id, targetMinor: 50_000, savedAlreadyMinor: 10_000 }
    await assert.rejects(createSavingsGoal({ ...input, targetMinor: 90_001 }), /invalidAmount/)
    const goal = await createSavingsGoal(input)
    assert.equal((await progress(goal)).sourceBalanceMinor, 90_000)
    assert.equal((await progress(goal)).owedMinor, 50_000)
    const payment = await pay(20_000)
    let view = await progress(goal)
    assert.equal(view.sourceBalanceMinor, 70_000)
    assert.equal(view.owedMinor, 30_000)
    assert.equal(view.savedMinor, 0)
    assert.equal(view.stillNeededMinor, 30_000)
    const edit = { ...dates(), id: goal.id, name: goal.name }
    await editSavingsGoal({ ...edit, targetMinor: 50_000 })
    assert.equal((await progress(goal)).owedMinor, 30_000)
    const finish = await pay(30_000)
    view = await progress(goal)
    assert.equal(view.status, 'paid')
    assert.equal(view.sourceBalanceMinor, 40_000)
    await voidMoneyPayment(finish.id, 'Wrong final payment')
    await voidMoneyPayment(payment.id, 'Wrong partial payment')
    view = await progress(goal)
    assert.equal(view.owedMinor, 50_000)
    assert.equal(view.savedMinor, 10_000)
    await editSavingsGoal({ ...edit, requestId: randomUUID(), targetMinor: null })
    assert.equal((await progress(goal)).owedMinor, 90_000)
    await closeSavingsGoal(goal.id)
  })

  it('replaces a recurring estimate with the posted amount without duplicating the bill', async () => {
    const date = dates()
    const category = track('expense-categories', await createExpenseCategory('Rent for savings'))
    const template = track('expense-templates', await createExpenseTemplate({
      categoryId: category.id, startDate: date.startsOn, active: true, name: 'Rent',
      defaultTotalMinor: 30_000, defaultVatMinor: 0, frequency: 'monthly', monthlyDay: Number(date.startsOn.slice(-2)),
    }))
    const goal = await createSavingsGoal({ ...date, sourceKind: 'recurringBill', sourceId: template.id, sourcePeriod: date.startsOn })
    assert.equal((await progress(goal)).estimated, true)
    const posted = track('expenses', await confirmExpenseOccurrence(template.id, date.startsOn, {
      idempotencyKey: randomUUID(), paymentStatus: 'unpaid', totalMinor: 31_000, vatMinor: 0,
    }))
    const view = await progress(goal)
    assert.equal(view.owedMinor, 31_000)
    assert.equal(view.estimated, false)
    await assert.rejects(createSavingsGoal({ ...dates(), sourceKind: 'expense', sourceId: posted.id }), /duplicateSource/)
    await reserve(goal, 10_000)
    await updateExpense(posted.id, {
      name: posted.name, categoryId: category.id, billDate: date.startsOn,
      paymentStatus: 'paid', paidAt: date.startsOn, paymentMethod: 'bank', totalMinor: 31_000, vatMinor: 0,
    })
    assert.equal((await progress(goal)).status, 'paid')
    assert.equal((await progress(goal)).usedForPaymentsMinor, 10_000)
  })

  it('uses pre-paid advances and replaces the salary forecast when the month is confirmed', async () => {
    const date = dates()
    const month = date.startsOn.slice(0, 7)
    const employee = track('employees', await createEmployee({ name: 'Salary goal employee' }))
    await saveCompensationPlan(employee.id, 'monthly', 100_000, [])
    const advance = track('employee-payroll-entries', await createPayrollPayout({
      employeeId: employee.id, amountMinor: 20_000, entryDate: date.startsOn, idempotencyKey: randomUUID(), paymentMethod: 'bank',
    }))
    const source = { sourceKind: 'payroll' as const, sourceId: employee.id, sourcePeriod: month }
    assert.equal((await getSavingsGoalSource(source)).amountMinor, 80_000)
    const goal = await createSavingsGoal({ ...date, ...source })
    await reserve(goal, 30_000)
    const { salary } = await createMonthlySalary({
      employeeId: employee.id, amountMinor: 105_000, salaryMonth: month, idempotencyKey: randomUUID(),
    })
    track('employee-payroll-entries', salary)
    assert.equal((await progress(goal)).owedMinor, 85_000)
    assert.equal((await progress(goal)).estimated, false)
    const payout = track('employee-payroll-entries', await createPayrollPayout({
      employeeId: employee.id, amountMinor: 10_000, entryDate: date.startsOn, idempotencyKey: randomUUID(), paymentMethod: 'bank',
    }))
    assert.equal((await progress(goal)).savedMinor, 20_000)
    await updatePayrollEntry(payout.id, { employeeId: employee.id, entryDate: date.startsOn, amountMinor: 15_000, paymentMethod: 'bank' })
    assert.equal((await progress(goal)).savedMinor, 15_000)
    assert.equal((await progress(goal)).owedMinor, 70_000)
    assert.equal((await payload.findByID({ collection: 'employee-payroll-entries', id: advance.id })).amountMinor, 20_000)
  })
})
