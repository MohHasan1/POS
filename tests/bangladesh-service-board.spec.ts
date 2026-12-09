import config from '@payload-config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, describe, it } from 'node:test'
import { getPayload } from 'payload'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { CashSummaryDocument } from '@/components/cash/CashSummaryDocument'
import { getPeriodBounds, todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { cashClosingReviewRevision } from '@/lib/cash-closing-review'
import { cashDrawerFigures, cashForTomorrowAllocation, ownerWithdrawalSections } from '@/lib/cash-summary-view'
import { dictionaryForLocale } from '@/lib/localization'
import { MARKET_PROFILES } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import { getBusinessReport } from '@/services/business-reporting'
import { closeCashDay, confirmCashClosingReview, getCashClosingForReport } from '@/services/cash-closing'
import { getCashReport, saveDailyCashOpening, startCashTracking } from '@/services/cash-report'
import { createExpenseCategory, createVariableExpense } from '@/services/expenses'
import { createMoneyAccount, createMoneyPayment, createMoneyPerson, getInvoiceMoneyAccount, getMoneyDashboard } from '@/services/money'
import { createProduct } from '@/services/products'
import { finalizeInvoiceWithSettlement } from '@/services/sale-settlement'
import { getSalesDashboard } from '@/services/sales-reporting'
import {
  addServiceBoardColumn,
  createServiceBoardSale,
  getServiceBoardView,
} from '@/services/service-board'
import { updateShopSettings } from '@/services/settings'

const productIds: string[] = []
const invoiceIds: string[] = []
const accountIds: string[] = []
const paymentIds: string[] = []
const personIds: string[] = []
const expenseIds: string[] = []
const categoryIds: string[] = []

describe('Bangladesh Service Board flow', () => {
  after(async () => {
    const payload = await getPayload({ config })
    await payload.updateGlobal({ slug: 'service-board-settings', data: { columns: [] } })
    await payload.delete({ collection: 'cash-closings', where: { countryCode: { equals: 'BD' } } })
    await payload.delete({ collection: 'cash-ledger', where: { countryCode: { equals: 'BD' } } })
    for (const id of expenseIds) await payload.delete({ collection: 'expenses', id })
    for (const id of categoryIds) await payload.delete({ collection: 'expense-categories', id })
    for (const id of paymentIds) await payload.delete({ collection: 'money-payments', id })
    for (const id of accountIds) await payload.delete({ collection: 'money-accounts', id })
    for (const id of invoiceIds) await payload.delete({ collection: 'invoices', id })
    for (const id of productIds) await payload.delete({ collection: 'products', id })
    for (const id of personIds) await payload.delete({ collection: 'money-people', id })
    await updateShopSettings({
      businessAddress: 'Riyadh, Saudi Arabia',
      countryCode: 'SA',
      sellerNameArabic: 'متجر الاختبار',
      sellerNameEnglish: 'Test Shop',
      secondaryLanguage: 'ar',
      vatNumber: '310000000000003',
    })
  })

  it('creates a tax-free BDT sale and returns it on the Dhaka-day board', async () => {
    await updateShopSettings({
      businessAddress: 'Dhaka, Bangladesh',
      countryCode: 'BD',
      sellerNameBangla: 'বাংলাদেশ সার্ভিস শপ',
      sellerNameEnglish: 'Bangladesh Service Shop',
      secondaryLanguage: 'bn',
    })
    const payload = await getPayload({ config })
    await payload.updateGlobal({ slug: 'service-board-settings', data: { columns: [] } })
    const product = await createProduct({
      nameBangla: 'চুল কাটা',
      nameEnglish: 'BD Board Haircut',
      priceIncludesVat: false,
      priceMinor: 5_000,
      sku: `BD-BOARD-${randomUUID().slice(0, 8)}`,
      translations: [{ language: 'bn', name: 'চুল কাটা' }],
      unitCostMinor: 0,
      vatCategory: 'exempt',
    })
    productIds.push(product.id)
    await addServiceBoardColumn(product.id)
    const person = await createMoneyPerson({ name: 'ঢাকা গ্রাহক', phone: '01700000000' })
    personIds.push(person.id)

    const invoice = await createServiceBoardSale({
      customerName: 'ঢাকা গ্রাহক',
      idempotencyKey: randomUUID(),
      items: [{ productId: product.id, quantityMilliunits: 2_000, unitPriceMinor: 5_000 }],
      note: 'বাংলাদেশ বোর্ড পরীক্ষা',
      settlement: {
        accountIdempotencyKey: randomUUID(),
        initialPayment: {
          amountMinor: 2_000,
          idempotencyKey: randomUUID(),
          paymentMethod: 'cash',
        },
        personId: person.id,
      },
    })
    invoiceIds.push(invoice.id)

    assert.equal(invoice.invoiceType, 'sales')
    assert.equal(invoice.salesChannel, 'serviceBoard')
    assert.equal(invoice.countryCode, 'BD')
    assert.equal(invoice.currencyCode, 'BDT')
    assert.equal(invoice.timeZone, 'Asia/Dhaka')
    assert.equal(invoice.taxMode, 'none')
    assert.equal(invoice.vatMinor, 0)
    assert.equal(invoice.totalMinor, 10_000)
    assert.equal(invoice.qrPayload, null)
    assert.equal(invoice.items[0].descriptionBangla, 'চুল কাটা')
    const moneyAccount = await getInvoiceMoneyAccount(invoice.id)
    assert.ok(moneyAccount)
    accountIds.push(moneyAccount.account.id)
    paymentIds.push(...moneyAccount.payments.map(({ id }) => id))
    assert.equal(moneyAccount.paidMinor, 2_000)
    assert.equal(moneyAccount.remainingMinor, 8_000)

    const view = await getServiceBoardView(new Date(invoice.issuedAt))
    assert.equal(view.market.countryCode, 'BD')
    assert.equal(view.market.currencyCode, 'BDT')
    assert.equal(view.market.timeZone, 'Asia/Dhaka')
    assert.equal(view.columns.length, 1)
    assert.equal(view.columns[0].cards.length, 1)
    assert.equal(view.columns[0].cards[0].customerName, 'ঢাকা গ্রাহক')
    assert.equal(view.columns[0].cards[0].paymentStatus, 'partial')
    assert.equal(view.columns[0].cards[0].remainingMinor, 8_000)
    assert.equal(view.columns[0].summary.todayQuantityMilliunits, 2_000)
    assert.equal(view.columns[0].summary.todayRevenueMinor, 10_000)
    assert.equal(view.summary.allSalesTodayMinor, 10_000)
    assert.equal(view.summary.moneyReceivedMinor, 2_000)
    assert.equal(view.summary.moneyToReceiveMinor, 8_000)

    const paidSale = await createServiceBoardSale({
      idempotencyKey: randomUUID(),
      cashAccount: 'bank',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 5_000 }],
    })
    invoiceIds.push(paidSale.id)
    const recordDate = todayDateInput(MARKET_PROFILES.BD)
    const loan = await createMoneyAccount({
      direction: 'owedToUs',
      idempotencyKey: randomUUID(),
      kind: 'moneyLent',
      originalAmountMinor: 3_000,
      personId: person.id,
      recordDate,
    })
    accountIds.push(loan.id)
    const collection = await createMoneyPayment({
      accountId: loan.id,
      amountMinor: 1_000,
      idempotencyKey: randomUUID(),
      paymentDate: recordDate,
      paymentMethod: 'cash',
    })
    paymentIds.push(collection.id)

    const [updatedBoard, dashboard, report, ledger] = await Promise.all([
      getServiceBoardView(),
      getSalesDashboard(),
      getBusinessReport({ period: 'today' }),
      getMoneyDashboard('owedToUs'),
    ])
    assert.equal(updatedBoard.summary.allSalesTodayMinor, 15_000)
    assert.equal(dashboard.today.totalMinor, 15_000)
    assert.deepEqual(dashboard.todayReceipts, { cashMinor: 2_000, bankMinor: 5_000 })
    assert.equal(report.summary.grossSalesMinor, 15_000)
    assert.equal(ledger.summary.paidMinor, 3_000)
    assert.equal(updatedBoard.summary.moneyReceivedMinor, ledger.summary.paidMinor)
    assert.equal(dashboard.moneyReceivedMinor, ledger.summary.paidMinor)
    assert.equal(report.summary.moneyReceivedMinor, ledger.summary.paidMinor)
    assert.equal(updatedBoard.summary.moneyToReceiveMinor, 8_000)
    assert.equal(dashboard.moneyToReceiveMinor, 8_000)
    assert.equal(report.summary.owedToUsMinor, 10_000)
  })

  it('matches the opening, drawer count, and owner pickup from the Notion example in BDT', async () => {
    const market = MARKET_PROFILES.BD
    const today = todayDateInput(market)
    const { nextDayStart } = getPeriodBounds(market)
    const payload = await getPayload({ config })
    await payload.delete({ collection: 'cash-ledger', where: { countryCode: { equals: 'BD' } } })
    await startCashTracking({ basis: 'startOfDay', cashMinor: 3_500, bankMinor: 0 })

    const product = await createProduct({ nameEnglish: 'Closing test sale', priceMinor: 1_000, priceIncludesVat: false, vatCategory: 'exempt' })
    productIds.push(product.id)
    for (const [cashAccount, unitPriceMinor] of [['cash', 142_000], ['bank', 26_000]] as const) {
      const { invoice } = await finalizeInvoiceWithSettlement({
        items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor }],
        idempotencyKey: randomUUID(), invoiceType: 'sales',
      }, { cashAccount })
      invoiceIds.push(invoice.id)
    }
    const category = await createExpenseCategory('Closing test expenses')
    categoryIds.push(category.id)
    const expense = await createVariableExpense({
      idempotencyKey: randomUUID(), categoryId: category.id, name: 'Morning supplies', billDate: today,
      totalMinor: 33_000, vatMinor: 0, paymentStatus: 'paid', paymentMethod: 'cash', paidAt: today,
    })
    expenseIds.push(expense.id)

    assert.deepEqual(await closeCashDay({
      requestId: randomUUID(), businessDate: today, expectedCashMinor: 112_500,
      actualCashMinor: 112_500, ownerPickupMinor: 112_500, nextDayCashMinor: 0,
      expectedBankMinor: 26_000, actualBankMinor: 26_000, bankPickupMinor: 10_000, note: '',
    }), { status: 'saved' })
    const closing = (await getCashClosingForReport({ period: 'yesterday' }, market, nextDayStart))?.closing
    assert(closing)
    assert.equal(closing.currencyCode, 'BDT')
    assert.equal(closing.timeZone, 'Asia/Dhaka')
    assert.equal(formatMoney(closing.actualCashMinor, market, 'en-BD'), '৳1,125.00')
    assert.equal(closing.actualCashMinor - closing.expectedCashMinor, 0)
    assert.equal(closing.actualCashMinor - closing.ownerPickupMinor, 0)

    const report = await getCashReport({ period: 'yesterday' }, market, 1, nextDayStart, undefined, 'total')
    assert.deepEqual(report.balances?.closing, { cashMinor: 0, bankMinor: 16_000 })
    assert.deepEqual(report.activity.breakdown.expensesPaid, { cashMinor: -33_000, bankMinor: 0 })
    assert.equal((await getBusinessReport({ period: 'today' })).summary.grossSalesMinor, 183_000)
    assert.deepEqual(report.activity.breakdown.adjustments, { cashMinor: 0, bankMinor: 0 })
    assert.deepEqual(report.activity.breakdown.ownerPickup, { cashMinor: -112_500, bankMinor: -10_000 })
    const dictionary = dictionaryForLocale('en')
    const copy = dictionary.cashSummary
    const drawer = cashDrawerFigures(report, copy, cashForTomorrowAllocation(report, closing.nextDayCashMinor))
    assert.deepEqual(drawer.bank, [
      { label: copy.startingBankBalance, value: 0 },
      { label: copy.bankIn, value: 26_000 },
      { label: copy.bankAdded, value: 0 },
      { label: copy.bankOut, value: 0 },
      { label: copy.totalBankExcludingOpening, value: 26_000 },
    ])
    assert.deepEqual(ownerWithdrawalSections(report, copy).map(({ title, values }) => [title, ...values.map(({ value }) => value)]),
      [[copy.cashTakenByOwner, 112_500, 0], [copy.bankWithdrawals, 10_000, 16_000]])
    const business = await getBusinessReport({ period: 'yesterday' }, 'en', false, nextDayStart)
    const html = renderToStaticMarkup(createElement(CashSummaryDocument, { cash: report, closing, dictionary, locale: 'en', report: business }))
    assert.match(html, /Starting cash[\s\S]*৳35\.00[\s\S]*Cash in[\s\S]*৳1,455\.00[\s\S]*Cash out[\s\S]*৳330\.00[\s\S]*Total cash \(excl\. starting\)[\s\S]*৳1,125\.00/)
    assert.match(html, /Starting bank balance[\s\S]*Bank in[\s\S]*৳260\.00[\s\S]*Bank out[\s\S]*Total bank \(excl\. starting\)[\s\S]*৳260\.00/)
    assert.match(html, /Cash taken by owner[\s\S]*Bank withdrawals[\s\S]*Bank balance left[\s\S]*৳160\.00/)
    const nextDay = await getCashReport({ period: 'today' }, market, 1, nextDayStart)
    assert.deepEqual(nextDay.balances?.carried, { cashMinor: 0, bankMinor: 0 })
  })

  it('reviews a backdated payment on its Dhaka business day and preserves the manual opening', async () => {
    const market = MARKET_PROFILES.BD
    const { todayStart } = getPeriodBounds(market)
    const beforeMidnight = new Date(todayStart.getTime() - 1)
    const today = todayDateInput(market)
    const yesterday = toMarketDateInput(beforeMidnight, market)
    const filter = { period: 'yesterday' } as const
    await saveDailyCashOpening({ date: yesterday, cashMinor: 5_000, bankMinor: 3_000 })
    await saveDailyCashOpening({ date: today, cashMinor: 1_500, bankMinor: 1_200 })
    assert.deepEqual(await closeCashDay({
      requestId: randomUUID(), businessDate: yesterday, expectedCashMinor: 5_000,
      actualCashMinor: 5_000, ownerPickupMinor: 1_000, nextDayCashMinor: 2_000, note: '',
    }, todayStart), { status: 'saved' })

    const category = await createExpenseCategory('Dhaka late expenses')
    categoryIds.push(category.id)
    for (const [date, amount] of [[today, 50], [yesterday, 700]] as const) {
      const expense = await createVariableExpense({
        idempotencyKey: randomUUID(), categoryId: category.id, name: 'Late bank payment', billDate: date,
        totalMinor: amount, vatMinor: 0, paymentStatus: 'paid', paymentMethod: 'bank', paidAt: date,
      })
      expenseIds.push(expense.id)
      if (date === today) assert.equal((await getCashClosingForReport(filter, market, new Date()))?.needsReview, null)
    }

    const pending = await getCashClosingForReport(filter, market, new Date())
    assert(pending?.closing)
    assert.deepEqual(pending.needsReview, {
      expected: { cashMinor: 4_000, bankMinor: 2_300 }, confirmed: { cashMinor: 4_000, bankMinor: 3_000 },
    })
    assert.deepEqual(await confirmCashClosingReview({
      requestId: randomUUID(), revision: cashClosingReviewRevision(pending.closing), businessDate: yesterday,
      expectedCashMinor: 4_000, actualCashMinor: 4_000, expectedBankMinor: 2_300, actualBankMinor: 2_250,
      nextDayCashMinor: 3_000, note: 'Reviewed the Dhaka bank statement',
    }), { status: 'saved' })
    assert.equal((await getCashClosingForReport(filter, market, new Date()))?.needsReview, null)
    const reviewed = await getCashReport(filter, market, 'all')
    assert.deepEqual(reviewed.balances?.closing, { cashMinor: 4_000, bankMinor: 2_250 })
    assert.equal(reviewed.activity.history.find(({ kind }) => kind === 'reconcile')?.effectiveAt, beforeMidnight.toISOString())
    assert.deepEqual((await getCashReport({ period: 'today' }, market, 1)).balances?.carried,
      { cashMinor: 1_500, bankMinor: 1_200 })
  })
})
