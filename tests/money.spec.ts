import config from '@payload-config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, describe, it } from 'node:test'
import { getPayload } from 'payload'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { MoneyStatementDocument } from '@/components/money/MoneyStatementDocument'
import { dateInputToISOString, todayDateInput } from '@/lib/calendar'
import { allocatePayment, oldestFirst } from '@/lib/money-allocations'
import { getBusinessReport } from '@/services/business-reporting'
import { getCashReport } from '@/services/cash-report'
import { addMoneyAmount, voidMoneyAddition } from '@/services/money-additions'
import { updateMoneyEntry } from '@/services/money-entry-edits'
import { getMoneyRecord } from '@/services/money-record'
import { createSplitPayment } from '@/services/money-split-payments'
import { loadGoalSources } from '@/services/savings-goal-sources'
import { MARKET_PROFILES } from '@/lib/market'
import { dictionaryForLocale } from '@/lib/localization'
import { buildMoneyStatement } from '@/lib/money-statement'
import { cashTenderResult, invoiceCashChange } from '@/lib/money'
import { filterMoneyRecords, getMoneyPersonBalances, moneyRelationId, summarizeMoneyAccounts } from '@/lib/money-accounts'
import {
  createMoneyAccount,
  createMoneyPayment,
  createMoneyPerson,
  getInvoiceMoneyAccount,
  getInvoicePaymentSummaries,
  getMoneyDashboard,
  getMoneyLedgerSummary,
  getMoneyOverview,
  voidMoneyAccount,
  updateMoneyAccount,
  updateMoneyPerson,
  updateMoneyRecordDetails,
  updateReceivedMoneyPaymentAmount,
  voidMoneyPayment,
} from '@/services/money'
import { finalizeInvoice } from '@/services/invoices'
import { createProduct } from '@/services/products'
import { voidReceiptVoucher } from '@/services/receipt-vouchers'
import { getSalesDashboard } from '@/services/sales-reporting'
import { updateShopSettings } from '@/services/settings'

const personIds: string[] = []
const accountIds: string[] = []
const paymentIds: string[] = []
const invoiceIds: string[] = []
const productIds: string[] = []
const voucherIds: string[] = []
const additionIds: string[] = []

for (const market of [MARKET_PROFILES.SA, MARKET_PROFILES.BD]) {
  it(`uses local midnight for statement dates in ${market.timeZone}`, () => {
    const start = Date.parse(dateInputToISOString('2025-06-01', market))
    const rows = [
      { id: 'first', kind: 'opening' as const, date: new Date(start - 1).toISOString(), amountMinor: 50_000, balanceMinor: 50_000 },
      { id: 'second', kind: 'credit' as const, date: new Date(start).toISOString(), number: 'CN-1', adjustmentMinor: -10_000, balanceMinor: 40_000 },
      { id: 'third', kind: 'credit' as const, date: new Date(start + 86_400_000).toISOString(), number: 'CN-2', adjustmentMinor: -5_000, balanceMinor: 35_000 },
    ]
    const statement = buildMoneyStatement(rows, 'confirmed', market, {
      from: '2025-06-01', to: '2025-06-01', includeNotes: false, includeVoided: false,
    })!
    assert.deepEqual([statement.openingMinor, statement.creditMinor, statement.closingMinor], [50_000, -10_000, 40_000])
    assert.equal(statement.entries.length, 1)
    assert.equal(statement.entries[0].row.id, 'second')
  })

  it(`calculates checkout cash change in ${market.currencyCode}`, () => {
    assert.deepEqual(cashTenderResult(' ', 1_730, market), { status: 'blank' })
    assert.deepEqual(cashTenderResult('17.30', 1_730, market), { status: 'ready', amountMinor: 0 })
    assert.deepEqual(cashTenderResult('20', 1_730, market), { status: 'ready', amountMinor: 270 })
    assert.deepEqual(cashTenderResult('15.25', 1_730, market), { status: 'short', amountMinor: 205 })
    for (const amount of ['17.301', '-5', 'abc', '9007199254740992']) {
      assert.deepEqual(cashTenderResult(amount, 1_730, market), { status: 'invalid' })
    }
  })
}

it('shows change and shortfalls against both Saudi totals and a single tax-free total', () => {
  const { SA, BD } = MARKET_PROFILES
  const compare = (cash: string) => invoiceCashChange(cash, 11500, 1500, SA).map(({ result }) => result)
  assert.deepEqual(compare('150'), [{ status: 'ready', amountMinor: 3500 }, { status: 'ready', amountMinor: 5000 }])
  assert.deepEqual(compare('110.25'), [{ status: 'short', amountMinor: 475 }, { status: 'ready', amountMinor: 1025 }])
  assert.deepEqual(compare('90'), [{ status: 'short', amountMinor: 2500 }, { status: 'short', amountMinor: 1000 }])
  assert.deepEqual(compare(''), [{ status: 'blank' }, { status: 'blank' }])
  assert.deepEqual(compare('1.234'), [{ status: 'invalid' }, { status: 'invalid' }])
  for (const market of [SA, BD]) {
    assert.deepEqual(invoiceCashChange('150', 10000, 0, market), [
      { label: 'total', amount: 10000, result: { status: 'ready', amountMinor: 5000 } },
    ])
  }
})

describe('money owed management', () => {
  after(async () => {
    const payload = await getPayload({ config })
    for (const id of paymentIds) {
      await payload.delete({ collection: 'cash-ledger', where: { source: { equals: 'payment:' + id } } })
      await payload.delete({ collection: 'money-payments', id })
    }
    for (const id of additionIds) await payload.delete({ collection: 'money-additions', id })
    for (const id of accountIds) await payload.delete({ collection: 'money-accounts', id })
    for (const id of voucherIds) await payload.delete({ collection: 'receipt-vouchers', id })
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

  it('stores and updates compact person contact details', async () => {
    const person = await createMoneyPerson({
      address: '12 Market Road, Dhaka',
      email: 'customer@example.com',
      name: 'Contact Details Customer',
      note: 'Prefers phone calls',
      phone: '01700000000',
    })
    personIds.push(person.id)
    assert.equal(person.email, 'customer@example.com')
    assert.equal(person.address, '12 Market Road, Dhaka')

    const updated = await updateMoneyPerson(person.id, {
      active: false,
      address: '15 New Market Road, Dhaka',
      email: 'updated@example.com',
      name: person.name,
      note: person.note || undefined,
      phone: person.phone || undefined,
    })
    assert.equal(updated.active, false)
    assert.equal(updated.email, 'updated@example.com')
    assert.equal(updated.address, '15 New Market Road, Dhaka')

    const cleared = await updateMoneyPerson(person.id, { active: false, name: person.name })
    assert.equal(cleared.email, null)
    assert.equal(cleared.address, null)
  })

  it('tracks partial and full payments without changing the original amount', async () => {
    await updateShopSettings({
      businessAddress: 'Riyadh, Saudi Arabia',
      countryCode: 'SA',
      sellerNameArabic: 'متجر اختبار',
      sellerNameEnglish: 'Money Test Shop',
      secondaryLanguage: 'ar',
      vatNumber: '310000000000003',
    })
    const person = await createMoneyPerson({ name: 'Customer One', phone: '0500000000' })
    personIds.push(person.id)
    const today = todayDateInput(MARKET_PROFILES.SA)
    const key = randomUUID()
    const account = await createMoneyAccount({
      direction: 'owedToUs',
      idempotencyKey: key,
      kind: 'moneyLent',
      originalAmountMinor: 10_000,
      personId: person.id,
      recordDate: today,
    })
    accountIds.push(account.id)
    assert.equal((await createMoneyAccount({
      direction: 'owedToUs', idempotencyKey: key, kind: 'moneyLent', originalAmountMinor: 10_000,
      personId: person.id, recordDate: today,
    })).id, account.id)

    const partial = await createMoneyPayment({
      accountId: account.id,
      amountMinor: 3_000,
      idempotencyKey: randomUUID(),
      paymentDate: today,
      paymentMethod: 'cash',
    })
    paymentIds.push(partial.id)
    let view = (await getMoneyDashboard('owedToUs')).accounts.find(({ account: item }) => item.id === account.id)!
    assert.equal(view.paidMinor, 3_000)
    assert.equal(view.remainingMinor, 7_000)
    assert.equal(view.derivedStatus, 'open')
    await assert.rejects(
      createMoneyPayment({
        accountId: account.id,
        amountMinor: 7_001,
        idempotencyKey: randomUUID(),
        paymentDate: today,
        paymentMethod: 'cash',
      }),
      /remaining amount/,
    )
    const final = await createMoneyPayment({
      accountId: account.id,
      amountMinor: 7_000,
      createReceiptVoucher: true,
      idempotencyKey: randomUUID(),
      paymentDate: today,
      paymentMethod: 'cash',
    })
    paymentIds.push(final.id)
    const voucherId = typeof final.receiptVoucher === 'string' ? final.receiptVoucher : final.receiptVoucher?.id
    assert.ok(voucherId)
    voucherIds.push(voucherId!)
    const payload = await getPayload({ config })
    assert.equal((await payload.findByID({ collection: 'receipt-vouchers', id: voucherId! })).status, 'issued')
    await assert.rejects(voidReceiptVoucher(voucherId!, 'Wrong'), /linked money payment/)
    view = (await getMoneyDashboard('owedToUs')).accounts.find(({ account: item }) => item.id === account.id)!
    assert.equal(view.remainingMinor, 0)
    assert.equal(view.derivedStatus, 'paid')
    await voidMoneyPayment(final.id, 'Entered incorrectly')
    assert.equal((await payload.findByID({ collection: 'receipt-vouchers', id: voucherId! })).status, 'voided')
    view = (await getMoneyDashboard('owedToUs')).accounts.find(({ account: item }) => item.id === account.id)!
    assert.equal(view.remainingMinor, 7_000)
  })

  it('corrects a received payment and replaces its receipt voucher once', async () => {
    const person = await createMoneyPerson({ name: 'Payment correction customer' })
    personIds.push(person.id)
    const today = todayDateInput(MARKET_PROFILES.SA)
    const account = await createMoneyAccount({
      direction: 'owedToUs', idempotencyKey: randomUUID(), kind: 'other', recordDate: today,
      personId: person.id, originalAmountMinor: 10_000,
    })
    accountIds.push(account.id)
    const original = await createMoneyPayment({
      accountId: account.id, amountMinor: 6_000, createReceiptVoucher: true,
      idempotencyKey: randomUUID(), paymentDate: today, paymentMethod: 'cash',
    })
    paymentIds.push(original.id)
    const originalVoucherId = moneyRelationId(original.receiptVoucher)
    assert(originalVoucherId)
    voucherIds.push(originalVoucherId)
    const payload = await getPayload({ config })
    const source = `payment:${original.id}`
    const { docs: [initialEntry] } = await payload.find({
      collection: 'cash-ledger', where: { activeSource: { equals: source } },
    })
    assert(initialEntry)
    const input = { paymentId: original.id, expectedAmountMinor: 6_000, amountMinor: 5_500 }
    await assert.rejects(updateReceivedMoneyPaymentAmount({ ...input, amountMinor: 10_001 }), /within the balance/)
    assert.equal((await payload.findByID({ collection: 'receipt-vouchers', id: originalVoucherId })).status, 'issued')

    const { payment } = await updateReceivedMoneyPaymentAmount(input)
    const newVoucherId = moneyRelationId(payment.receiptVoucher)
    assert(newVoucherId)
    voucherIds.push(newVoucherId)
    assert.notEqual(newVoucherId, originalVoucherId)
    assert.equal(payment.id, original.id)
    assert.equal(payment.paymentDate, original.paymentDate)
    assert.equal(payment.amountMinor, 5_500)
    assert.equal(moneyRelationId((await updateReceivedMoneyPaymentAmount(input)).payment.receiptVoucher), newVoucherId)
    await assert.rejects(updateReceivedMoneyPaymentAmount({ ...input, amountMinor: 5_000 }), /payment changed/i)

    const originalVoucher = await payload.findByID({ collection: 'receipt-vouchers', id: originalVoucherId })
    const replacement = await payload.findByID({ collection: 'receipt-vouchers', id: newVoucherId })
    assert.equal(originalVoucher.status, 'voided')
    assert.equal(originalVoucher.amountMinor, 6_000)
    assert.equal(replacement.status, 'issued')
    assert.equal(replacement.amountMinor, 5_500)
    assert.notEqual(replacement.voucherNumber, originalVoucher.voucherNumber)

    const { docs: entries } = await payload.find({ collection: 'cash-ledger', where: { source: { equals: source } } })
    assert.equal(entries.length, 3)
    assert(entries.every(({ effectiveAt }) => effectiveAt === initialEntry.effectiveAt))
    assert.equal(entries.reduce((total, entry) => total + entry.cashMinor, 0), 5_500)
    const view = (await getMoneyDashboard('owedToUs')).accounts.find(({ account: item }) => item.id === account.id)
    assert.equal(view?.paidMinor, 5_500)
    assert.equal(view?.remainingMinor, 4_500)
  })

  it('locks invoice amounts and stores supplier products as references only', async () => {
    const person = await createMoneyPerson({ name: 'Supplier and Customer' })
    personIds.push(person.id)
    const product = await createProduct({
      nameEnglish: 'Reference Product',
      priceIncludesVat: true,
      priceMinor: 11_500,
      unitCostMinor: 2_000,
      vatCategory: 'standard',
    })
    productIds.push(product.id)
    const invoice = await finalizeInvoice({
      idempotencyKey: randomUUID(),
      invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    })
    invoiceIds.push(invoice.id)
    const today = todayDateInput(MARKET_PROFILES.SA)
    const linked = await createMoneyAccount({
      direction: 'owedToUs',
      idempotencyKey: randomUUID(),
      invoiceId: invoice.id,
      kind: 'unpaidInvoice',
      originalAmountMinor: 1,
      personId: person.id,
      recordDate: today,
    })
    accountIds.push(linked.id)
    assert.equal(linked.originalAmountMinor, invoice.totalMinor)
    const addition = await addMoneyAmount({
      accountId: linked.id, description: 'Extra charge', entryDate: today, amountMinor: 100, idempotencyKey: randomUUID(),
    })
    additionIds.push(addition.id)
    assert.equal(moneyRelationId(addition.account), linked.id)
    const ledger = (await getMoneyRecord(linked.id))!
    assert.deepEqual(ledger.rows.map(({ balanceMinor }) => balanceMinor), [11_500, 11_600])
    assert.equal((await getMoneyOverview('owedToUs', person.id)).accounts.length, 1)
    const edited = await updateMoneyAccount(linked.id, {
      kind: 'unpaidInvoice',
      originalAmountMinor: 999_999,
      personId: person.id,
      recordDate: today,
    })
    assert.equal(edited.originalAmountMinor, invoice.totalMinor)
    const openingEdit = { kind: 'opening' as const, accountId: linked.id, id: linked.id, expectedUpdatedAt: edited.updatedAt,
      amountMinor: invoice.totalMinor, description: 'Delivery note' }
    await assert.rejects(updateMoneyEntry({ ...openingEdit, amountMinor: 1 }), /linked document/)
    await updateMoneyEntry(openingEdit)
    assert.equal((await getMoneyRecord(linked.id))?.view.account.note, 'Delivery note')
    assert.equal((await getInvoiceMoneyAccount(invoice.id))?.account.id, linked.id)
    const before = (await getCashReport({ period: 'today' }, MARKET_PROFILES.SA, 1)).activity.breakdown
    const payment = await createMoneyPayment({
      accountId: linked.id, paymentDate: today, amountMinor: 11_600, paymentMethod: 'cash', idempotencyKey: randomUUID(),
    })
    paymentIds.push(payment.id)
    const settled = (await getMoneyRecord(linked.id))!
    assert.equal(settled.view.paidMinor, 11_600)
    assert.equal(settled.view.remainingMinor, 0)
    assert.equal((await getInvoiceMoneyAccount(invoice.id))?.paidMinor, 11_500)
    assert.equal((await getInvoicePaymentSummaries([invoice])).get(invoice.id)?.paidMinor, 11_500)
    const cash = (await getCashReport({ period: 'today' }, MARKET_PROFILES.SA, 1)).activity.breakdown
    assert.equal(cash.salesReceived.cashMinor - before.salesReceived.cashMinor, 10_000)
    assert.equal(cash.otherIn.cashMinor - before.otherIn.cashMinor, 100)
    await assert.rejects(voidMoneyAddition(addition.id, 'Too much'), /negative/)
    await voidMoneyPayment(payment.id, 'Reversed')
    await voidMoneyAddition(addition.id, 'Reversed')
    assert.equal((await getMoneyRecord(linked.id))?.view.remainingMinor, 11_500)
    await assert.rejects(
      createMoneyAccount({
        direction: 'owedToUs', idempotencyKey: randomUUID(), invoiceId: invoice.id,
        kind: 'unpaidInvoice', personId: person.id, recordDate: today,
      }),
      /already being tracked/,
    )

    const payable = await createMoneyAccount({
      direction: 'weOwe',
      idempotencyKey: randomUUID(),
      kind: 'supplierCredit',
      originalAmountMinor: 25_000,
      personId: person.id,
      products: [{ productId: product.id, quantityMilliunits: 2_500, unitPriceMinor: 3_500 }],
      recordDate: today,
    })
    accountIds.push(payable.id)
    assert.equal(payable.products?.[0].quantityMilliunits, 2_500)
    assert.equal(payable.products?.[0].unitPriceMinor, 3_500)
    assert.equal(payable.originalAmountMinor, 8_750)
    await assert.rejects(
      createMoneyAccount({
        direction: 'weOwe',
        idempotencyKey: randomUUID(),
        kind: 'supplierCredit',
        personId: person.id,
        products: [
          { productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 2_000 },
          { productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 2_000 },
        ],
        recordDate: today,
      }),
      /only once/,
    )
    const unchangedProduct = await (await getPayload({ config })).findByID({ collection: 'products', id: product.id })
    assert.equal(unchangedProduct.unitCostMinor, 2_000)
  })

  it('stores and filters historical payables without changing stock', async () => {
    const person = await createMoneyPerson({ name: 'Historical Supplier', phone: '0501234567' })
    personIds.push(person.id)
    const other = await createMoneyPerson({ name: 'Other Historical Supplier' })
    personIds.push(other.id)
    const product = await createProduct({
      nameEnglish: 'Historical supplier item',
      priceMinor: 12_000,
      priceIncludesVat: false,
      vatCategory: 'standard',
    })
    productIds.push(product.id)
    const base = { kind: 'pastTransaction' as const, recordDate: '2020-05-01' }
    const payable = await createMoneyAccount({
      ...base, direction: 'weOwe', idempotencyKey: randomUUID(),
      personId: person.id, dueDate: '2020-05-06', reference: 'PAPER-2020-01',
      products: [{ productId: product.id, quantityMilliunits: 2_000, unitPriceMinor: 3_500 }],
    })
    accountIds.push(payable.id)
    const separate = await createMoneyAccount({
      ...base, direction: 'weOwe', idempotencyKey: randomUUID(),
      personId: other.id, originalAmountMinor: 24_000, reference: 'PAPER-2020-02',
    })
    accountIds.push(separate.id)
    await assert.rejects(createMoneyAccount({
      ...base, direction: 'owedToUs', idempotencyKey: randomUUID(),
      personId: other.id, originalAmountMinor: 24_000,
    }), /valid record type/)
    assert.equal(payable.originalAmountMinor, 7_000)
    assert.equal(payable.products?.[0].productSnapshot.name, product.nameEnglish)

    const payment = await createMoneyPayment({
      accountId: payable.id, amountMinor: 1_000, idempotencyKey: randomUUID(),
      paymentDate: '2020-05-04', paymentMethod: 'cash',
    })
    paymentIds.push(payment.id)
    const dashboard = await getMoneyDashboard('weOwe')
    const search = { from: base.recordDate, to: base.recordDate, search: 'paper-2020', kind: base.kind }
    const matches = filterMoneyRecords(dashboard.accounts, dashboard.market, search)
    assert.equal(matches.length, 2)
    assert.equal(filterMoneyRecords(matches, dashboard.market, { ...search, search: product.nameEnglish }).length, 1)
    assert.equal(filterMoneyRecords(matches, dashboard.market, { ...search, from: '2020-05-02' }).length, 0)
    const selected = matches.filter(({ account }) => moneyRelationId(account.person) === person.id)
    assert.deepEqual(summarizeMoneyAccounts(selected), {
      openRecords: 1, overdueMinor: 6_000, paidMinor: 1_000, remainingMinor: 6_000,
    })
    assert.deepEqual(getMoneyPersonBalances(matches, dashboard.people, 'en').map(({ person, remainingMinor }) => [person.id, remainingMinor]), [
      [person.id, 6_000], [other.id, 24_000],
    ])
    const updated = await updateMoneyAccount(payable.id, {
      ...base, personId: person.id, reference: 'PAPER-2020-01',
      products: [{ productId: product.id, quantityMilliunits: 2_000, unitPriceMinor: 4_000 }],
    })
    assert.equal(updated.originalAmountMinor, 8_000)
    const payload = await getPayload({ config })
    const { totalDocs } = await payload.count({ collection: 'stock-movements', where: { product: { equals: product.id } } })
    assert.equal(totalDocs, 0)
  })

  it('summarizes each person across all records and includes people with settled history', async () => {
    const person = await createMoneyPerson({ name: 'Ali' })
    const settled = await createMoneyPerson({ name: 'Zakir' })
    personIds.push(person.id, settled.id)
    const create = async (personId: string, day: number) => {
      const account = await createMoneyAccount({
        direction: 'weOwe', kind: 'supplierCredit', title: `Delivery ${day}`, originalAmountMinor: 1_000,
        personId, idempotencyKey: randomUUID(), recordDate: `2020-05-0${day}`,
      })
      accountIds.push(account.id)
      return account
    }
    for (const day of [1, 2, 3, 4]) await create(person.id, day)
    const paid = await create(person.id, 5)
    const payment = await createMoneyPayment({
      accountId: paid.id, paymentDate: '2020-05-05', paymentMethod: 'cash', amountMinor: 1_000, idempotencyKey: randomUUID(),
    })
    paymentIds.push(payment.id)
    const voided = await create(settled.id, 6)
    await voidMoneyAccount(voided.id, 'Duplicate')
    const dashboard = await getMoneyOverview('weOwe')
    const records = dashboard.accounts.filter(({ account }) => personIds.slice(-2).includes(moneyRelationId(account.person)!))
    const balances = getMoneyPersonBalances(records, dashboard.people, 'en')
    assert.deepEqual(balances.map(({ person, remainingMinor, openRecords }) => [person.id, remainingMinor, openRecords]), [
      [person.id, 4_000, 4], [settled.id, 0, 0],
    ])
    assert.equal((await getMoneyOverview('weOwe', person.id)).accounts.length, 5)
    const settledRecords = filterMoneyRecords(records, dashboard.market, { from: '', to: '', search: '', status: 'paid' })
    assert.equal(getMoneyPersonBalances(settledRecords, dashboard.people, 'en')[0].remainingMinor, 0)
  })

  it('prints an inclusive statement with the carried balance and keeps private details and voids opt-in', async () => {
    const person = await createMoneyPerson({ name: 'Statement customer' })
    personIds.push(person.id)
    const account = await createMoneyAccount({
      personId: person.id, idempotencyKey: randomUUID(), recordDate: '2020-05-31',
      direction: 'owedToUs', kind: 'moneyLent', originalAmountMinor: 50_000,
      reference: 'Private-Reference', note: 'Private-Description',
    })
    accountIds.push(account.id)
    const payment = await createMoneyPayment({
      accountId: account.id, idempotencyKey: randomUUID(), amountMinor: 10_000, paymentDate: '2020-06-01',
      paymentMethod: 'cash', note: 'Private-Payment', reference: 'Private-Payment-Reference',
    })
    paymentIds.push(payment.id)
    const addition = await addMoneyAmount({
      accountId: account.id, amountMinor: 1_000, idempotencyKey: randomUUID(),
      entryDate: '2020-06-30', description: 'Private-Addition',
    })
    additionIds.push(addition.id)
    const voided = await addMoneyAmount({
      accountId: account.id, amountMinor: 2_000, idempotencyKey: randomUUID(),
      entryDate: '2020-06-30', description: 'Private-Void',
    })
    additionIds.push(voided.id)
    await voidMoneyAddition(voided.id, 'Private-Reason')
    const record = (await getMoneyRecord(account.id))!
    const defaults = { from: '2020-06-01', to: '2020-06-30', includeNotes: false, includeVoided: false }
    const select = (options: Partial<typeof defaults>) =>
      buildMoneyStatement(record.rows, record.view.account.status, record.market, { ...defaults, ...options })
    const june = select({})!
    assert.deepEqual([june.openingMinor, june.addedMinor, june.paidMinor, june.closingMinor], [50_000, 1_000, 10_000, 41_000])
    assert.equal(june.entries.length, 2)
    const day = select({ to: '2020-06-01' })!
    assert.equal(day.closingMinor, 40_000)
    const empty = select({ from: '2020-06-02', to: '2020-06-29' })!
    assert.deepEqual([empty.openingMinor, empty.closingMinor, empty.entries.length], [40_000, 40_000, 0])
    assert.equal(select({ from: '2020-07-01' }), null)
    assert.equal(select({ from: '2020-02-30' }), null)
    const print = (statement: typeof june) => renderToStaticMarkup(createElement(MoneyStatementDocument, {
      account: record.view.account, statement, dictionary: dictionaryForLocale('en'), locale: 'en',
      report: { market: record.market, generatedAt: account.createdAt, businessName: 'Test Shop' },
    }))
    assert.doesNotMatch(print(june), /Private-|Voided/)
    assert.match(print(empty), /No entries in this date range/)
    const withVoids = select({ includeVoided: true })!
    assert.equal(withVoids.entries.length, 3)
    assert.deepEqual([withVoids.addedMinor, withVoids.closingMinor], [1_000, 41_000])
    assert.match(print(withVoids), /Voided/)
    assert.doesNotMatch(print(withVoids), /Private-/)
    const detailed = print(select({ includeNotes: true, includeVoided: true })!)
    for (const text of ['Reference', 'Description', 'Payment', 'Payment-Reference', 'Addition', 'Void', 'Reason']) {
      assert.ok(detailed.includes('Private-' + text))
    }
  })

  it('reopens a manual record, checks the running balance and updates period reports and savings', async () => {
    const market = MARKET_PROFILES.SA
    const payload = await getPayload({ config })
    const person = await createMoneyPerson({ name: 'Ali' })
    personIds.push(person.id)
    const account = await createMoneyAccount({
      direction: 'weOwe', kind: 'supplierCredit', title: 'Delivery 1', originalAmountMinor: 10_000,
      personId: person.id, idempotencyKey: randomUUID(), recordDate: '2020-05-01',
    })
    accountIds.push(account.id)
    const payment = await createMoneyPayment({
      accountId: account.id, amountMinor: 10_000, idempotencyKey: randomUUID(),
      paymentDate: '2020-05-02', paymentMethod: 'cash',
    })
    paymentIds.push(payment.id)
    assert.equal((await getMoneyRecord(account.id))?.view.derivedStatus, 'paid')
    const details = { title: ' Delivery 2 ', reference: 'REF-12', note: 'New details\nSecond line' }
    await updateMoneyRecordDetails(account.id, details)
    const renamed = (await getMoneyRecord(account.id))!
    assert.equal(renamed.view.account.title, 'Delivery 2')
    assert.equal(renamed.view.account.recordNumber, account.recordNumber)
    assert.equal(renamed.view.remainingMinor, 0)
    assert.equal(renamed.view.payments[0].id, payment.id)
    assert.equal(filterMoneyRecords([renamed.view], market, { search: 'second line', from: '', to: '' }).length, 1)
    await assert.rejects(updateMoneyRecordDetails(account.id, { ...details, title: 'x'.repeat(161) }))
    await assert.rejects(updateMoneyRecordDetails(account.id, { ...details, reference: 'x'.repeat(121) }))
    await assert.rejects(updateMoneyRecordDetails(account.id, { ...details, note: 'x'.repeat(501) }))
    const input = {
      accountId: account.id, amountMinor: 2_000, idempotencyKey: randomUUID(),
      entryDate: '2020-05-04', description: 'Extra items',
    }
    const before = await getMoneyLedgerSummary('weOwe', {})
    const priorRange = { end: dateInputToISOString('2020-05-04', market) }
    const beforeAddition = await getMoneyLedgerSummary('weOwe', priorRange)
    const entry = await addMoneyAmount(input)
    additionIds.push(entry.id)
    assert.equal((await addMoneyAmount(input)).id, entry.id)
    const record = (await getMoneyRecord(account.id))!
    assert.equal(record.view.derivedStatus, 'open')
    assert.deepEqual(record.rows.map(({ balanceMinor }) => balanceMinor), [10_000, 0, 2_000])
    assert.equal((await getMoneyOverview('weOwe', person.id)).summary.remainingMinor, 2_000)
    const prior = await getMoneyLedgerSummary('weOwe', priorRange)
    assert.deepEqual(prior, beforeAddition)
    const after = await getMoneyLedgerSummary('weOwe', {})
    assert.equal(after.remainingMinor - before.remainingMinor, 2_000)
    assert.equal(after.paidMinor, before.paidMinor)
    const report = await getBusinessReport({ period: 'all' })
    assert.equal(report.summary.weOweMinor, after.remainingMinor)
    const links = [{ sourceKind: 'payable' as const, sourceId: account.id }, { sourceKind: 'person' as const, sourceId: person.id }]
    const goals = await loadGoalSources(links, { req: { payload }, market, now: new Date() })
    for (const link of links) assert.equal(goals.resolve(link)?.amountMinor, 2_000)
    await assert.rejects(createMoneyPayment({
      accountId: account.id, amountMinor: 1_000, idempotencyKey: randomUUID(),
      paymentDate: '2020-05-03', paymentMethod: 'cash',
    }), /negative/)
    const later = await createMoneyPayment({
      accountId: account.id, amountMinor: 1_000, idempotencyKey: randomUUID(),
      paymentDate: '2020-05-04', paymentMethod: 'cash',
    })
    paymentIds.push(later.id)
    await assert.rejects(voidMoneyAddition(entry.id, 'Mistake'), /negative/)
    await voidMoneyPayment(later.id, 'Mistake')
    await voidMoneyAddition(entry.id, 'Duplicate')
    const updated = (await getMoneyRecord(account.id))!
    assert.deepEqual(updated.rows.map(({ balanceMinor }) => balanceMinor), [10_000, 0, 0, 0])
    assert.equal(updated.rows[2].voidReason, 'Duplicate')
    assert.equal(updated.view.derivedStatus, 'paid')
  })

  it('saves, retries and voids a split payment atomically with its cash entries and vouchers', async () => {
    const payload = await getPayload({ config })
    const person = await createMoneyPerson({ name: 'Split payment customer' })
    personIds.push(person.id)
    const date = todayDateInput(MARKET_PROFILES.SA)
    const records = []
    for (const amount of [4_000, 6_000]) {
      const account = await createMoneyAccount({
        direction: 'owedToUs', kind: 'moneyLent', originalAmountMinor: amount,
        personId: person.id, recordDate: date, idempotencyKey: randomUUID(),
      })
      accountIds.push(account.id)
      records.push(account)
    }
    const views = oldestFirst((await getMoneyOverview('owedToUs', person.id)).accounts)
    const suggested = allocatePayment(views, 7_000, {})
    assert.equal(suggested[0].amountMinor, views[0].remainingMinor)
    assert.equal(suggested[1].amountMinor, 7_000 - views[0].remainingMinor)
    assert.deepEqual(allocatePayment(views, 5_000, { [views[1].account.id]: 2_000 }).map((row) => row.amountMinor), [3_000, 2_000])
    const input = {
      personId: person.id, direction: 'owedToUs' as const, paymentDate: date, paymentMethod: 'cash' as const,
      idempotencyKey: randomUUID(), amountMinor: 5_000, createReceiptVoucher: true,
      allocations: records.map(({ id }) => ({ accountId: id, amountMinor: 2_500 })),
    }
    const before = await getCashReport({ period: 'today' }, MARKET_PROFILES.SA, 1)
    await assert.rejects(createSplitPayment({
      ...input, amountMinor: 9_500, allocations: [input.allocations[0], { accountId: records[1].id, amountMinor: 7_000 }],
    }), /remaining amount/)
    assert.equal((await getMoneyOverview('owedToUs', person.id)).summary.paidMinor, 0)
    const payments = await createSplitPayment(input)
    for (const payment of payments) {
      paymentIds.push(payment.id)
      voucherIds.push(moneyRelationId(payment.receiptVoucher)!)
    }
    assert.deepEqual((await createSplitPayment(input)).map(({ id }) => id).sort(), payments.map(({ id }) => id).sort())
    const overview = await getMoneyOverview('owedToUs', person.id)
    assert.equal(overview.summary.remainingMinor, 5_000)
    assert.equal(overview.summary.paidMinor, 5_000)
    const paid = await getCashReport({ period: 'today' }, MARKET_PROFILES.SA, 1)
    assert.equal(paid.activity.net.cashMinor - before.activity.net.cashMinor, 5_000)
    await assert.rejects(updateReceivedMoneyPaymentAmount({
      paymentId: payments[0].id, expectedAmountMinor: 2_500, amountMinor: 2_000,
    }), /split payment/)
    const edit = { kind: 'payment' as const, accountId: records[0].id, id: payments[0].id,
      expectedUpdatedAt: payments[0].updatedAt, amountMinor: 2_000, description: 'Corrected delivery payment' }
    await updateMoneyEntry(edit)
    await updateMoneyEntry(edit)
    const corrected = (await getMoneyRecord(records[0].id))!.view.payments[0]
    assert.equal(corrected.paymentGroupId, payments[0].paymentGroupId)
    assert.equal(corrected.note, edit.description)
    const replacementId = moneyRelationId(corrected.receiptVoucher)!
    voucherIds.push(replacementId)
    const voucher = await payload.findByID({ collection: 'receipt-vouchers', id: replacementId })
    assert.deepEqual([voucher.amountMinor, voucher.notes, voucher.status], [2_000, edit.description, 'issued'])
    assert.equal((await getMoneyRecord(records[1].id))?.view.paidMinor, 2_500)
    assert.equal((await getCashReport({ period: 'today' }, MARKET_PROFILES.SA, 1)).activity.net.cashMinor - before.activity.net.cashMinor, 4_500)
    await voidMoneyPayment(payments[0].id, 'Wrong split')
    assert.equal((await getMoneyOverview('owedToUs', person.id)).summary.remainingMinor, 10_000)
    for (const payment of payments) {
      const voucher = await payload.findByID({ collection: 'receipt-vouchers', id: moneyRelationId(payment.receiptVoucher)! })
      assert.equal(voucher.status, 'voided')
    }
    assert.deepEqual((await getCashReport({ period: 'today' }, MARKET_PROFILES.SA, 1)).activity.net, before.activity.net)
  })

  it('edits an opening, addition and outgoing payment on the same ledger and rejects stale or negative corrections', async () => {
    const market = MARKET_PROFILES.SA
    const person = await createMoneyPerson({ name: 'Payable corrections' })
    personIds.push(person.id)
    const account = await createMoneyAccount({
      direction: 'weOwe', kind: 'other', personId: person.id, recordDate: '2020-01-01',
      originalAmountMinor: 10_000, idempotencyKey: randomUUID(),
    })
    accountIds.push(account.id)
    const addition = await addMoneyAmount({
      accountId: account.id, entryDate: '2020-01-03', amountMinor: 2_000, description: 'Second delivery', idempotencyKey: randomUUID(),
    })
    additionIds.push(addition.id)
    const payment = await createMoneyPayment({
      accountId: account.id, paymentDate: '2020-01-02', amountMinor: 8_000, paymentMethod: 'cash',
      reference: 'Ref 1', idempotencyKey: randomUUID(),
    })
    paymentIds.push(payment.id)
    const opening = { kind: 'opening' as const, accountId: account.id, id: account.id, expectedUpdatedAt: account.updatedAt,
      amountMinor: 9_000, description: 'First delivery' }
    await assert.rejects(updateMoneyEntry({ ...opening, amountMinor: 7_000 }), /negative/)
    await updateMoneyEntry(opening)
    await assert.rejects(updateMoneyEntry({ ...opening, description: 'Stale change' }), /changed/)
    await updateMoneyEntry({ kind: 'addition', accountId: account.id, id: addition.id, expectedUpdatedAt: addition.updatedAt,
      amountMinor: 3_000, description: 'Additional items' })
    const edit = { kind: 'payment' as const, accountId: account.id, id: payment.id, expectedUpdatedAt: payment.updatedAt,
      amountMinor: 9_000, description: 'Partial payment' }
    await assert.rejects(updateMoneyEntry({ ...edit, amountMinor: 10_000 }), /negative/)
    const before = await getCashReport({ period: 'all' }, market, 1)
    await updateMoneyEntry(edit)
    const record = (await getMoneyRecord(account.id))!
    assert.deepEqual(record.rows.map(({ balanceMinor }) => balanceMinor), [9_000, 0, 3_000])
    assert.equal(record.view.account.note, opening.description)
    assert.equal(record.view.additions[0].description, 'Additional items')
    assert.equal(record.view.payments[0].note, edit.description)
    assert.equal(record.view.payments[0].reference, payment.reference)
    const after = await getCashReport({ period: 'all' }, market, 1)
    assert.equal(after.activity.breakdown.moneyPaidToPeople.cashMinor - before.activity.breakdown.moneyPaidToPeople.cashMinor, -1_000)
    assert.equal((await getMoneyOverview('weOwe', person.id)).summary.remainingMinor, 3_000)
    await voidMoneyPayment(payment.id, 'Duplicate')
    await assert.rejects(updateMoneyEntry(edit), /voided/)
  })

  it('posts loan advances once, adjusts the opening cash and reverses both movements when voided', async () => {
    const market = MARKET_PROFILES.SA
    const person = await createMoneyPerson({ name: 'Borrower' })
    personIds.push(person.id)
    const today = todayDateInput(market)
    const before = await getCashReport({ period: 'today' }, market, 1)
    const input = {
      personId: person.id, direction: 'owedToUs' as const, kind: 'moneyLent' as const, originalAmountMinor: 500,
      recordDate: today, openingCashAccount: 'cash' as const, idempotencyKey: randomUUID(),
    }
    const account = await createMoneyAccount(input)
    accountIds.push(account.id)
    await createMoneyAccount(input)
    await updateMoneyAccount(account.id, { ...input, originalAmountMinor: 600 })
    const entry = await addMoneyAmount({
      accountId: account.id, amountMinor: 200, entryDate: today, cashAccount: 'bank',
      idempotencyKey: randomUUID(), description: 'Extra loan',
    })
    additionIds.push(entry.id)
    const after = await getCashReport({ period: 'today' }, market, 1)
    assert.equal(after.activity.net.cashMinor - before.activity.net.cashMinor, -600)
    const details = { title: 'Loan', note: 'Repay in parts', reference: '' }
    await updateMoneyRecordDetails(account.id, details)
    assert.deepEqual((await getCashReport({ period: 'today' }, market, 1)).activity.net, after.activity.net)
    assert.equal(after.activity.net.bankMinor - before.activity.net.bankMinor, -200)
    assert.deepEqual(after.activity.breakdown.salesReceived, before.activity.breakdown.salesReceived)
    await updateMoneyEntry({ kind: 'addition', id: entry.id, accountId: account.id, expectedUpdatedAt: entry.updatedAt,
      amountMinor: 300, description: 'Updated loan' })
    const corrected = await getCashReport({ period: 'today' }, market, 1)
    assert.equal(corrected.activity.net.bankMinor - before.activity.net.bankMinor, -300)
    await voidMoneyAddition(entry.id, 'Duplicate')
    await voidMoneyAccount(account.id, 'Wrong record')
    await assert.rejects(updateMoneyRecordDetails(account.id, details), /voided/)
    assert.deepEqual((await getCashReport({ period: 'today' }, market, 1)).activity.net, before.activity.net)
  })

  it('stores Bangladesh balances and payments in BDT with Dhaka dates', async () => {
    await updateShopSettings({
      businessAddress: 'Dhaka, Bangladesh',
      countryCode: 'BD',
      sellerNameBangla: 'টাকার হিসাব',
      sellerNameEnglish: 'Bangladesh Money Shop',
      secondaryLanguage: 'bn',
    })
    const before = await getSalesDashboard()
    const person = await createMoneyPerson({ name: 'Dhaka Lender' })
    personIds.push(person.id)
    const date = todayDateInput(MARKET_PROFILES.BD)
    const account = await createMoneyAccount({
      direction: 'weOwe',
      idempotencyKey: randomUUID(),
      kind: 'pastTransaction',
      originalAmountMinor: 50_000,
      personId: person.id,
      recordDate: date,
    })
    accountIds.push(account.id)
    assert.equal(account.countryCode, 'BD')
    assert.equal(account.currencyCode, 'BDT')
    assert.equal(account.timeZone, 'Asia/Dhaka')
    const addition = await addMoneyAmount({
      accountId: account.id, description: 'Extra parts', entryDate: date, amountMinor: 350, idempotencyKey: randomUUID(),
    })
    additionIds.push(addition.id)
    assert.equal(addition.entryDate, dateInputToISOString(date, MARKET_PROFILES.BD))
    const payment = await createMoneyPayment({
      accountId: account.id,
      amountMinor: 10_000,
      idempotencyKey: randomUUID(),
      paymentDate: date,
      paymentMethod: 'cash',
    })
    paymentIds.push(payment.id)
    assert.equal(payment.currencyCode, 'BDT')
    assert.equal(payment.timeZone, 'Asia/Dhaka')
    const after = await getSalesDashboard()
    assert.equal(after.moneyToPayMinor - before.moneyToPayMinor, 40_350)
    assert.equal((await getMoneyRecord(account.id))?.rows.at(-1)?.balanceMinor, 40_350)
    assert.equal(after.moneyPaidMinor - before.moneyPaidMinor, 10_000)
    assert.equal(after.today.totalMinor, before.today.totalMinor)
  })
})
