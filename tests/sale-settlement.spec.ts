import config from '@payload-config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, describe, it } from 'node:test'
import { getPayload } from 'payload'

import { getPeriodBounds, todayDateInput } from '@/lib/calendar'
import { MARKET_PROFILES } from '@/lib/market'
import { buildBusinessReport } from '@/services/business-reporting'
import { finalizeInvoiceWithSettlement } from '@/services/sale-settlement'
import {
  createMoneyPayment,
  createMoneyPerson,
  getAvailableMoneyInvoices,
  getInvoicePaymentSummaries,
  restoreInvoiceMoneyAccount,
  summarizeMoneyLedger,
  updateMoneyAccount,
  voidMoneyAccount,
} from '@/services/money'
import { createProduct } from '@/services/products'
import { updateShopSettings } from '@/services/settings'

const personIds: string[] = []
const productIds: string[] = []
const invoiceIds: string[] = []
const accountIds: string[] = []
const paymentIds: string[] = []

describe('invoice settlement tracking', () => {
  after(async () => {
    const payload = await getPayload({ config })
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

  it('atomically tracks a partial Checkout payment without moving sales or profit', async () => {
    await updateShopSettings({
      businessAddress: 'Riyadh, Saudi Arabia',
      countryCode: 'SA',
      sellerNameArabic: 'متجر التسوية',
      sellerNameEnglish: 'Settlement Shop',
      secondaryLanguage: 'ar',
      vatNumber: '310000000000003',
    })
    const person = await createMoneyPerson({ name: 'Credit Customer', phone: '0500000000' })
    personIds.push(person.id)
    const product = await createProduct({
      nameEnglish: 'Settlement Service',
      priceIncludesVat: true,
      priceMinor: 11_500,
      unitCostMinor: 2_000,
      vatCategory: 'standard',
    })
    productIds.push(product.id)
    const invoiceKey = randomUUID()
    const accountKey = randomUUID()
    const initialPaymentKey = randomUUID()
    const input = {
      idempotencyKey: invoiceKey,
      invoiceType: 'simplified' as const,
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }
    const settlement = {
      accountIdempotencyKey: accountKey,
      initialPayment: {
        amountMinor: 2_500,
        idempotencyKey: initialPaymentKey,
        paymentMethod: 'cash' as const,
      },
      personId: person.id,
    }
    const created = await finalizeInvoiceWithSettlement(input, {}, settlement)
    invoiceIds.push(created.invoice.id)
    accountIds.push(created.account!.id)
    paymentIds.push(created.initialPayment!.id)
    assert.equal(created.invoice.totalMinor, 11_500)
    assert.equal(created.account?.originalAmountMinor, 11_500)
    assert.equal(created.initialPayment?.amountMinor, 2_500)

    const summary = (await getInvoicePaymentSummaries([created.invoice])).get(created.invoice.id)!
    assert.deepEqual(summary, {
      paidMinor: 2_500,
      personName: 'Credit Customer',
      remainingMinor: 9_000,
      status: 'partial',
    })

    const withMethods = (await getInvoicePaymentSummaries([created.invoice], { includeMethods: true })).get(created.invoice.id)
    assert.deepEqual(withMethods?.methods, ['cash'])
    assert.equal(withMethods?.bankPaymentPending, false)

    const retried = await finalizeInvoiceWithSettlement(input, {}, settlement)
    assert.equal(retried.invoice.id, created.invoice.id)
    assert.equal(retried.account?.id, created.account?.id)
    assert.equal(retried.initialPayment?.id, created.initialPayment?.id)

    const payload = await getPayload({ config })
    assert.equal((await payload.find({ collection: 'invoices', where: { idempotencyKey: { equals: invoiceKey } } })).totalDocs, 1)
    assert.equal((await payload.find({ collection: 'money-accounts', where: { idempotencyKey: { equals: accountKey } } })).totalDocs, 1)
    assert.equal((await payload.find({ collection: 'money-payments', where: { idempotencyKey: { equals: initialPaymentKey } } })).totalDocs, 1)

    const report = buildBusinessReport({
      commissionOverrides: [],
      costOverrides: [],
      employees: [],
      expenses: [],
      invoices: [created.invoice],
      moneyAccounts: [created.account!],
      moneyPayments: [created.initialPayment!],
      payrollEntries: [],
      products: [product],
    }, { period: 'all' }, MARKET_PROFILES.SA, 'ar', new Date(created.invoice.issuedAt))
    assert.equal(report.summary.grossSalesMinor, 11_500)
    assert.equal(report.summary.owedToUsMinor, 9_000)
    assert.equal(report.summary.grossProfitMinor, 8_000)

    const bounds = getPeriodBounds(MARKET_PROFILES.SA, new Date(created.invoice.issuedAt))
    const cashBeforeFinal = summarizeMoneyLedger(
      [created.account!],
      [created.initialPayment!],
      'owedToUs',
      { start: bounds.todayStart.toISOString(), end: bounds.nextDayStart.toISOString() },
      new Date(),
    )
    assert.equal(cashBeforeFinal.paidMinor, 2_500)
    assert.equal(cashBeforeFinal.invoiceRemainingMinor, 9_000)

    const finalPayment = await createMoneyPayment({
      accountId: created.account!.id,
      amountMinor: 9_000,
      idempotencyKey: randomUUID(),
      paymentDate: todayDateInput(MARKET_PROFILES.SA),
      paymentMethod: 'cash',
    })
    paymentIds.push(finalPayment.id)
    const paidSummary = (await getInvoicePaymentSummaries([created.invoice])).get(created.invoice.id)!
    assert.equal(paidSummary.status, 'paid')
    assert.equal(paidSummary.remainingMinor, 0)
    await assert.rejects(updateMoneyAccount(created.account!.id, {
      excludeInvoiceVat: true, kind: 'unpaidInvoice', personId: person.id, recordDate: todayDateInput(MARKET_PROFILES.SA),
    }), /less than money already paid/)
  })

  it('collects the subtotal on linked invoices with VAT excluded from the balance', async () => {
    const market = MARKET_PROFILES.SA
    const today = todayDateInput(market)
    const person = await createMoneyPerson({ name: 'Subtotal collection customer' })
    personIds.push(person.id)
    const product = await createProduct({
      nameEnglish: 'VAT collection fixture', priceIncludesVat: true, priceMinor: 11_500, unitCostMinor: 2_000, vatCategory: 'standard',
    })
    productIds.push(product.id)
    const input = {
      idempotencyKey: randomUUID(), invoiceType: 'simplified' as const,
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }
    const settlement = {
      accountIdempotencyKey: randomUUID(), excludeInvoiceVat: true, personId: person.id,
      initialPayment: { amountMinor: 2_500, idempotencyKey: randomUUID(), paymentMethod: 'cash' as const },
    }
    await assert.rejects(finalizeInvoiceWithSettlement(input, {}, {
      ...settlement, initialPayment: { ...settlement.initialPayment, amountMinor: 10_000 },
    }), /less than the amount to collect/)
    const { invoice, account, initialPayment } = await finalizeInvoiceWithSettlement(input, {}, settlement)
    assert(account && initialPayment)
    invoiceIds.push(invoice.id)
    accountIds.push(account.id)
    paymentIds.push(initialPayment.id)
    assert.equal(invoice.totalMinor, 11_500)
    assert.equal(invoice.vatMinor, 1_500)
    assert.equal(account.originalAmountMinor, 10_000)

    const edit = { kind: 'unpaidInvoice' as const, personId: person.id, recordDate: today }
    const remaining = async () => (await getInvoicePaymentSummaries([invoice])).get(invoice.id)?.remainingMinor
    assert.equal(await remaining(), 7_500)
    await updateMoneyAccount(account.id, { ...edit, excludeInvoiceVat: false })
    assert.equal(await remaining(), 9_000)
    const subtotalAccount = await updateMoneyAccount(account.id, { ...edit, excludeInvoiceVat: true })
    await updateMoneyAccount(account.id, { ...edit, note: 'Collection note' })
    assert.equal(await remaining(), 7_500)

    const report = buildBusinessReport({
      commissionOverrides: [], costOverrides: [], employees: [], expenses: [], invoices: [invoice],
      moneyAccounts: [subtotalAccount], moneyPayments: [initialPayment], payrollEntries: [], products: [product],
    }, { period: 'all' }, market, 'ar', new Date())
    assert.equal(report.summary.grossSalesMinor, 11_500)
    assert.equal(report.summary.vatMinor, 1_500)
    assert.equal(report.summary.netSalesMinor, 10_000)
    assert.equal(report.summary.grossProfitMinor, 8_000)
    assert.equal(report.summary.owedToUsMinor, 7_500)

    const payment = {
      accountId: account.id, idempotencyKey: randomUUID(), paymentDate: today, paymentMethod: 'cash' as const,
    }
    await assert.rejects(createMoneyPayment({ ...payment, amountMinor: 7_501 }), /greater than the remaining amount/)
    paymentIds.push((await createMoneyPayment({ ...payment, amountMinor: 7_500 })).id)
    const paid = (await getInvoicePaymentSummaries([invoice])).get(invoice.id)
    assert.equal(paid?.paidMinor, 10_000)
    assert.equal(paid?.status, 'paid')
    assert.equal(paid?.remainingMinor, 0)
  })

  it('lets a voided invoice return to the picker and restores its balance without VAT', async () => {
    const person = await createMoneyPerson({ name: 'Voided balance fixture' })
    personIds.push(person.id)
    const product = await createProduct({
      nameEnglish: 'Unpaid service fixture', priceIncludesVat: true, priceMinor: 11_500, vatCategory: 'standard',
    })
    productIds.push(product.id)
    const { invoice, account } = await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 11_500 }],
    }, {}, { accountIdempotencyKey: randomUUID(), personId: person.id })
    assert(account)
    invoiceIds.push(invoice.id)
    accountIds.push(account.id)

    const inPicker = async () => (await getAvailableMoneyInvoices()).some(({ id }) => id === invoice.id)
    assert.equal(await inPicker(), false)
    const voided = await voidMoneyAccount(account.id, 'Correct the balance to exclude VAT')
    assert(voided.voidedAt)
    assert.equal(await inPicker(), true)
    assert.deepEqual((await getInvoicePaymentSummaries([invoice])).get(invoice.id), {
      paidMinor: 0, remainingMinor: 11_500, status: 'unpaid',
    })

    const input = {
      invoiceId: invoice.id, personId: person.id, excludeInvoiceVat: true,
      direction: 'owedToUs' as const, kind: 'unpaidInvoice' as const,
      idempotencyKey: randomUUID(), recordDate: todayDateInput(MARKET_PROFILES.SA),
    }
    const restored = await restoreInvoiceMoneyAccount(input, voided.voidedAt)
    assert.equal(restored.id, account.id)
    assert.equal(restored.recordNumber, account.recordNumber)
    assert.equal(restored.idempotencyKey, account.idempotencyKey)
    assert.equal(restored.voidReason, voided.voidReason)
    assert.equal(restored.status, 'confirmed')
    assert.equal(restored.originalAmountMinor, 10_000)
    assert.equal((await restoreInvoiceMoneyAccount(input, voided.voidedAt)).id, account.id)
    assert.equal(await inPicker(), false)
    const payload = await getPayload({ config })
    assert.equal((await payload.count({ collection: 'money-accounts', where: { invoice: { equals: invoice.id } } })).totalDocs, 1)
    assert.equal((await payload.findByID({ collection: 'invoices', id: invoice.id })).totalMinor, 11_500)
  })

  it('rolls back the invoice when its required person is inactive', async () => {
    const payload = await getPayload({ config })
    const person = await createMoneyPerson({ name: 'Inactive Credit Customer' })
    personIds.push(person.id)
    await payload.update({ collection: 'money-people', id: person.id, data: { active: false } })
    const product = await createProduct({
      nameEnglish: 'Rollback Service',
      priceIncludesVat: true,
      priceMinor: 1_150,
      vatCategory: 'standard',
    })
    productIds.push(product.id)
    const invoiceKey = randomUUID()
    await assert.rejects(
      finalizeInvoiceWithSettlement(
        {
          idempotencyKey: invoiceKey,
          invoiceType: 'simplified',
          items: [{ productId: product.id, quantityMilliunits: 1_000, unitPriceMinor: 1_150 }],
        },
        {},
        { accountIdempotencyKey: randomUUID(), personId: person.id },
      ),
      /active person/,
    )
    assert.equal((await payload.find({ collection: 'invoices', where: { idempotencyKey: { equals: invoiceKey } } })).totalDocs, 0)
  })
})
