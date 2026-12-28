import config from '@payload-config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, it } from 'node:test'
import { getPayload } from 'payload'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { InvoiceBody } from '@/components/invoices/InvoiceBody'
import { dateInputToISOString } from '@/lib/calendar'
import { MARKET_PROFILES, marketSupports } from '@/lib/market'
import type { ProductSummary } from '@/lib/pos-types'
import { finalizeInvoice, getInvoice } from '@/services/invoices'
import { getCashReport } from '@/services/cash-report'
import { createMoneyPerson, getInvoicePaymentSummaries, getMoneyLedgerSummary } from '@/services/money'
import { finalizeInvoiceWithSettlement } from '@/services/sale-settlement'
import { buildSalesDashboard } from '@/services/sales-reporting'
import { buildServiceBoardView } from '@/services/service-board'
import { updateShopSettings } from '@/services/settings'

const invoiceIds: string[] = []
const personIds: string[] = []
const accountIds: string[] = []
const paymentIds: string[] = []
let productId = ''

describe('historical paper sales', () => {
  afterEach(async () => {
    const payload = await getPayload({ config })
    for (const id of paymentIds.splice(0)) await payload.delete({ collection: 'money-payments', id })
    for (const id of accountIds.splice(0)) await payload.delete({ collection: 'money-accounts', id })
    for (const id of invoiceIds.splice(0)) {
      await payload.delete({ collection: 'cash-ledger', where: { source: { equals: `sale:${id}` } } })
      await payload.delete({ collection: 'invoices', id })
    }
    for (const id of personIds.splice(0)) await payload.delete({ collection: 'money-people', id })
    if (productId) await payload.delete({ collection: 'products', id: productId })
    productId = ''
    await updateShopSettings({
      businessAddress: 'Riyadh, Saudi Arabia',
      countryCode: 'SA',
      secondaryLanguage: 'ar',
      sellerNameArabic: 'متجر الاختبار',
      sellerNameEnglish: 'Test Shop',
      vatNumber: '310000000000003',
    })
  })

  for (const country of ['SA', 'BD'] as const) {
    it(`records a fully paid ${country} past sale once on the original day, with VAT excluded from cash activity`, async () => {
      const market = MARKET_PROFILES[country]
      if (country === 'BD') {
        await updateShopSettings({
          businessAddress: 'Dhaka, Bangladesh', countryCode: 'BD', sellerNameEnglish: 'Test Shop', secondaryLanguage: 'bn',
        })
      }
      const date = '2026-01-07'
      const issuedAt = new Date(dateInputToISOString(date, market))
      const input = {
        idempotencyKey: randomUUID(), invoiceType: 'sales' as const,
        items: [{ descriptionEnglish: 'Paper sale', descriptionArabic: 'خدمة', quantityMilliunits: 1000,
          unitPriceMinor: 1000, priceIncludesVat: false, vatCategory: 'standard' as const }],
      }
      const options = { entrySource: 'paperBackfill' as const, issuedAt, issuedAtPrecision: 'dateOnly' as const,
        deductHistoricalStock: false, requirePaymentAccount: true }
      const activity = async (day: string) => (await getCashReport({ period: 'custom', startDate: day, endDate: day },
        market, 1, new Date('2026-01-09T12:00:00Z'))).activity.breakdown.salesReceived
      const before = await activity(date)
      const nextDay = await activity('2026-01-08')
      await assert.rejects(finalizeInvoiceWithSettlement(input, options), /Cash or Bank/)
      const cashAccount = country === 'SA' ? 'bank' : 'cash'
      const { invoice } = await finalizeInvoiceWithSettlement(input, { ...options, cashAccount })
      invoiceIds.push(invoice.id)
      assert.equal(invoice.cashAccount, cashAccount)
      assert.equal(invoice.totalMinor, country === 'SA' ? 1150 : 1000)
      const retry = await finalizeInvoiceWithSettlement(input, { ...options, cashAccount })
      assert.equal(retry.invoice.id, invoice.id)
      const payload = await getPayload({ config })
      const { docs } = await payload.find({ collection: 'cash-ledger', where: { source: { equals: `sale:${invoice.id}` } } })
      assert.equal(docs.length, 1)
      assert.equal(docs[0].effectiveAt, issuedAt.toISOString())
      assert.equal(docs[0].cashMinor + docs[0].bankMinor, invoice.totalMinor)
      const payment = (await getInvoicePaymentSummaries([invoice], { includeMethods: true })).get(invoice.id)
      assert.equal(payment?.status, 'paid')
      assert.deepEqual(payment?.methods, [cashAccount === 'bank' ? 'bank_transfer' : 'cash'])
      assert.deepEqual(await activity(date), {
        bankMinor: before.bankMinor + (cashAccount === 'bank' ? 1000 : 0),
        cashMinor: before.cashMinor + (cashAccount === 'cash' ? 1000 : 0),
      })
      assert.deepEqual(await activity('2026-01-08'), nextDay)
    })
  }

  it('uses the original date and contributes to reports and Service Board totals', async () => {
    const market = MARKET_PROFILES.BD
    await updateShopSettings({
      businessAddress: 'Dhaka, Bangladesh',
      countryCode: 'BD',
      sellerNameBangla: 'পরীক্ষার দোকান',
      sellerNameEnglish: 'Test Shop',
      secondaryLanguage: 'bn',
    })
    const payload = await getPayload({ config })
    const product = await payload.create({
      collection: 'products',
      data: {
        active: true,
        nameBangla: 'পুরোনো সেবা',
        nameEnglish: 'Historical service',
        priceIncludesVat: false,
        priceMinor: 1_150,
        vatCategory: 'exempt',
      },
    })
    productId = product.id
    const reference = `PAPER-${randomUUID()}`
    const issuedAt = new Date(dateInputToISOString('2026-11-10', market))
    const input = {
      idempotencyKey: randomUUID(),
      invoiceType: 'sales' as const,
      items: [
        {
          productId: product.id,
          quantityMilliunits: 2_000,
          unitPriceMinor: 1_150,
        },
      ],
    }
    const invoice = await finalizeInvoice(input, {
      entrySource: 'paperBackfill',
      externalReference: reference,
      issuedAt,
      issuedAtPrecision: 'dateOnly',
    })
    invoiceIds.push(invoice.id)

    assert.equal(invoice.entrySource, 'paperBackfill')
    assert.equal(invoice.externalReference, reference)
    assert.equal(invoice.issuedAtPrecision, 'dateOnly')
    assert.equal(invoice.issuedAt, issuedAt.toISOString())
    assert.equal(invoice.qrPayload, null)
    assert.equal(invoice.totalMinor, 2_300)

    const dashboard = buildSalesDashboard(
      [invoice],
      new Date('2026-11-15T12:00:00.000Z'),
      market,
      'bn',
    )
    assert.equal(dashboard.month.totalMinor, 2_300)
    assert.equal(dashboard.year.totalMinor, 2_300)
    assert.equal(dashboard.allTime.totalMinor, 2_300)

    const summary: ProductSummary = product
    const board = buildServiceBoardView([summary], [invoice], market, 'bn')
    assert.equal(board.columns[0].cards[0].externalReference, reference)
    assert.equal(board.columns[0].summary.todayRevenueMinor, 2_300)

    await assert.rejects(
      finalizeInvoice(
        { ...input, idempotencyKey: randomUUID() },
        {
          entrySource: 'paperBackfill',
          externalReference: reference,
          issuedAt,
          issuedAtPrecision: 'dateOnly',
        },
      ),
      /already been recorded/,
    )

    const invoiceWithoutReference = await finalizeInvoice(
      { ...input, idempotencyKey: randomUUID() },
      {
        entrySource: 'paperBackfill',
        issuedAt,
        issuedAtPrecision: 'dateOnly',
      },
    )
    invoiceIds.push(invoiceWithoutReference.id)
    assert.equal(invoiceWithoutReference.externalReference, null)
    assert.equal(marketSupports(MARKET_PROFILES.BD, 'historicalSales'), true)

    const customer = await createMoneyPerson({ name: 'Past sale customer' })
    personIds.push(customer.id)
    for (const amount of [0, 600]) {
      const recorded = await finalizeInvoiceWithSettlement(
        { ...input, idempotencyKey: randomUUID() },
        { entrySource: 'paperBackfill', issuedAt, issuedAtPrecision: 'dateOnly' },
        {
          accountIdempotencyKey: randomUUID(),
          personId: customer.id,
          initialPayment: amount ? { amountMinor: amount, paymentMethod: 'cash', idempotencyKey: randomUUID() } : undefined,
        },
      )
      invoiceIds.push(recorded.invoice.id)
      assert.ok(recorded.account)
      accountIds.push(recorded.account.id)
      if (recorded.initialPayment) paymentIds.push(recorded.initialPayment.id)
      assert.equal(recorded.invoice.totalMinor, 2_300)
      assert.equal(recorded.account.recordDate, issuedAt.toISOString())
      assert.equal(recorded.account.originalAmountMinor, 2_300)
      assert.equal(recorded.initialPayment?.paymentDate, amount ? issuedAt.toISOString() : undefined)
    }
    const nextDay = dateInputToISOString('2026-11-11', market)
    const [pastDay, followingDay] = await Promise.all([
      getMoneyLedgerSummary('owedToUs', { start: issuedAt.toISOString(), end: nextDay }),
      getMoneyLedgerSummary('owedToUs', { start: nextDay, end: dateInputToISOString('2026-11-12', market) }),
    ])
    assert.equal(pastDay.paidMinor, 600)
    assert.equal(pastDay.invoiceRemainingMinor, 4_000)
    assert.equal(followingDay.paidMinor, 0)
  })

  it('records Saudi past sales without allocating a tax invoice number or issuing a QR', async () => {
    const market = MARKET_PROFILES.SA
    assert.equal(marketSupports(market, 'historicalSales'), true)
    const date = '2026-02-09'
    const issuedAt = new Date(dateInputToISOString(date, market))
    const items = [{ descriptionEnglish: 'Recorded service', descriptionArabic: 'خدمة',
      quantityMilliunits: 1_000, unitPriceMinor: 1_000, priceIncludesVat: false, vatCategory: 'standard' as const }]
    const createLive = () => finalizeInvoice({ idempotencyKey: randomUUID(), invoiceType: 'simplified', items },
      { issuedAt, cashAccount: 'cash' })
    const original = await createLive()
    invoiceIds.push(original.id)

    const input = { idempotencyKey: randomUUID(), invoiceType: 'sales' as const, items }
    const options = { entrySource: 'paperBackfill' as const, issuedAt, issuedAtPrecision: 'dateOnly' as const,
      externalReference: 'ORIGINAL-PAPER-42' }
    const record = await finalizeInvoice(input, options)
    invoiceIds.push(record.id)
    const next = await createLive()
    invoiceIds.push(next.id)
    assert.equal((await finalizeInvoice(input, options)).id, record.id)

    assert.equal(original.invoiceNumber, 'INV-20260209-0001')
    assert.equal(record.invoiceNumber, 'PAST-20260209-0001')
    assert.equal(next.invoiceNumber, 'INV-20260209-0002')
    assert(original.qrPayload)
    assert.equal((await getInvoice(original.id))?.qrPayload, original.qrPayload)
    assert(next.qrPayload)
    assert.equal(record.qrPayload, null)
    assert.equal(record.invoiceType, 'sales')
    assert.equal(record.issuedAt, issuedAt.toISOString())
    assert.deepEqual([record.subtotalMinor, record.vatMinor, record.totalMinor], [1_000, 150, 1_150])
    const month = buildSalesDashboard([record], new Date('2026-02-10T10:00:00Z'), market, market.defaultSecondaryLanguage).month
    assert.equal(month.totalMinor, 1_150)

    const payload = await getPayload({ config })
    const receipts = await payload.count({ collection: 'cash-ledger', where: { source: { equals: `sale:${record.id}` } } })
    assert.equal(receipts.totalDocs, 0)

    const print = renderToStaticMarkup(createElement(InvoiceBody, { invoice: record, standard: false, qrDataURL: 'data:image/png;base64,test' }))
    assert.match(print, /Past Sale Record/)
    assert.match(print, /Original sale date/)
    assert.match(print, /ORIGINAL-PAPER-42/)
    assert.doesNotMatch(print, /Simplified Tax Invoice|ZATCA QR/)
  })
})
