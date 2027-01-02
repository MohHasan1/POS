import config from '@payload-config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, describe, it } from 'node:test'
import { getPayload } from 'payload'

import { invoiceDateBounds, invoiceHistoryHref, invoiceHistoryQuery } from '@/lib/invoice-history'
import { MARKET_PROFILES } from '@/lib/market'
import { minorToDecimal } from '@/lib/money'
import { DEFAULT_INVOICE_ADDRESS } from '@/lib/pos-types'
import { applyInvoiceSubtotal, calculateInvoiceTotals, calculateLine, invoiceLineAdjustmentMinor } from '@/lib/vat'
import { decodeZatcaQr } from '@/lib/zatca-qr'
import { correctHistoricalSaleNumber } from '@/services/historical-sale-corrections'
import { correctHistoricalSaleDate } from '@/services/historical-sale-date'
import { finalizeInvoice, getAdjacentInvoiceIds, getInvoiceHistory, getInvoices } from '@/services/invoices'
import { createProduct } from '@/services/products'

const createdInvoiceIds: string[] = []
const createdProductIds: string[] = []

describe('invoice finalization', () => {
  after(async () => {
    const payload = await getPayload({ config })
    for (const id of createdInvoiceIds) {
      await payload.delete({ collection: 'invoices', id })
    }
    for (const id of createdProductIds) {
      await payload.delete({ collection: 'products', id })
    }
  })

  it('returns the original invoice when the idempotency key is reused', async () => {
    const payload = await getPayload({ config })
    await payload.updateGlobal({
      slug: 'shop-settings',
      data: {
        displayName: 'QuickPOS Display Name',
        sellerNameArabic: 'متجر الاختبار',
        sellerNameEnglish: 'Test Shop',
        vatNumber: '310000000000003',
        businessAddress: 'Riyadh, Saudi Arabia',
        defaultPriceIncludesVat: true,
      },
    })

    const input = {
      idempotencyKey: randomUUID(),
      invoiceType: 'simplified' as const,
      items: [
        {
          descriptionEnglish: 'Test item',
          descriptionArabic: 'عنصر اختبار',
          unitPriceMinor: 1150,
          quantityMilliunits: 1000,
          vatCategory: 'standard' as const,
          priceIncludesVat: true,
        },
      ],
    }

    const first = await finalizeInvoice(input)
    createdInvoiceIds.push(first.id)
    const second = await finalizeInvoice(input)
    const count = await payload.count({
      collection: 'invoices',
      where: { idempotencyKey: { equals: input.idempotencyKey } },
    })

    assert.equal(second.id, first.id)
    assert.equal(count.totalDocs, 1)
    assert.equal(first.seller.nameEnglish, 'Test Shop')

    const qrFields = decodeZatcaQr(first.qrPayload!)
    assert.equal(qrFields.sellerName, first.seller.nameArabic)
    assert.equal(qrFields.vatNumber, first.seller.vatNumber)
    assert.equal(new Date(qrFields.timestamp).getTime(), new Date(first.issuedAt).getTime())
    assert.equal(qrFields.total, minorToDecimal(first.totalMinor))
    assert.equal(qrFields.vatTotal, minorToDecimal(first.vatMinor))
  })

  it('allows a standard invoice for a non-VAT-registered buyer', async () => {
    const invoice = await finalizeInvoice({
      buyer: {
        address: 'Jeddah, Saudi Arabia',
        name: 'Walk-in Business Customer',
      },
      idempotencyKey: randomUUID(),
      invoiceType: 'standard',
      items: [
        {
          descriptionEnglish: 'Consulting service',
          descriptionArabic: 'خدمة استشارية',
          unitPriceMinor: 10_000,
          quantityMilliunits: 1000,
          vatCategory: 'standard',
          priceIncludesVat: false,
        },
      ],
    })
    createdInvoiceIds.push(invoice.id)

    assert.equal(invoice.buyer?.name, 'Walk-in Business Customer')
    assert.equal(invoice.buyer?.address, 'Jeddah, Saudi Arabia')
    assert.equal(invoice.buyer?.vatNumber, null)
    assert.equal(invoice.buyer?.identification, null)
  })

  it('excludes internal product information from invoice snapshots and QR data', async () => {
    const info = 'Staff-only reference for ' + randomUUID()
    const product = await createProduct({
      nameEnglish: 'Staff reference test product', internalInfo: info,
      priceMinor: 1000, priceIncludesVat: false, vatCategory: 'standard',
    })
    createdProductIds.push(product.id)
    const invoice = await finalizeInvoice({
      idempotencyKey: randomUUID(),
      invoiceType: 'simplified',
      items: [{
        productId: product.id, descriptionEnglish: product.nameEnglish,
        unitPriceMinor: product.priceMinor, quantityMilliunits: 1000,
        vatCategory: product.vatCategory, priceIncludesVat: false,
      }],
    })
    createdInvoiceIds.push(invoice.id)
    assert.equal(invoice.totalMinor, 1150)
    assert.equal(invoice.items[0].descriptionEnglish, product.nameEnglish)
    assert(!JSON.stringify(invoice).includes(info))
    assert(!JSON.stringify(decodeZatcaQr(invoice.qrPayload!)).includes(info))
  })

  it('orders same-day invoices by sequence and respects filtered navigation', async () => {
    const search = `navigation-${randomUUID()}`
    async function createInvoice(time: string, externalReference: string) {
      const invoice = await finalizeInvoice({
        idempotencyKey: randomUUID(),
        invoiceType: 'simplified',
        items: [{
          descriptionEnglish: 'Navigation fixture', unitPriceMinor: 1000, quantityMilliunits: 1000,
          vatCategory: 'standard', priceIncludesVat: false,
        }],
      }, { issuedAt: new Date(`2026-01-07T${time}Z`), externalReference })
      createdInvoiceIds.push(invoice.id)
      return invoice
    }

    const oldest = await createInvoice('09:00:00', `${search}-oldest`)
    const unrelated = await createInvoice('09:30:00', randomUUID())
    const middle = await createInvoice('10:00:00', `${search}-middle`)
    const newest = await createInvoice('10:00:00', `${search}-newest`)

    assert.deepEqual((await getInvoices(search)).map(({ id }) => id), [newest.id, middle.id, oldest.id])
    assert.deepEqual(await getAdjacentInvoiceIds(middle, undefined, undefined, 'date'), { older: unrelated.id, newer: newest.id })
    assert.deepEqual(await getAdjacentInvoiceIds(middle, search, undefined, 'date'), { older: oldest.id, newer: newest.id })
    assert.deepEqual(await getAdjacentInvoiceIds(newest, search, undefined, 'date'), { older: middle.id, newer: null })
    assert.deepEqual(await getAdjacentInvoiceIds(oldest, search, undefined, 'date'), { older: null, newer: middle.id })
  })

  it('defaults to sale date and preserves the optional invoice-number order for corrected past sales', async () => {
    const search = randomUUID()
    async function pastSale(date: string) {
      const invoice = await finalizeInvoice({
        idempotencyKey: randomUUID(), invoiceType: 'sales',
        items: [{ descriptionEnglish: 'Paper sale', quantityMilliunits: 1000, unitPriceMinor: 8500,
          vatCategory: 'standard', priceIncludesVat: false }],
      }, {
        entrySource: 'paperBackfill', issuedAtPrecision: 'dateOnly', issuedAt: new Date(`${date}T00:00:00+03:00`),
        externalReference: `${search}-${date}`,
      })
      createdInvoiceIds.push(invoice.id)
      return invoice
    }

    const corrected = await pastSale('2025-12-29')
    const sameDay = await pastSale('2025-12-01')
    const nextDay = await pastSale('2025-12-02')
    assert.equal(await correctHistoricalSaleDate({
      invoiceId: corrected.id, originalDate: '2025-12-29', saleDate: '2025-12-01', paymentIds: [],
    }), undefined)
    const byNumber = await getInvoiceHistory(search, 1, undefined, 'number')
    assert.deepEqual(byNumber.docs.map(({ id }) => id), [corrected.id, nextDay.id, sameDay.id])
    assert.equal(byNumber.docs[0].invoiceNumber, corrected.invoiceNumber)
    assert.deepEqual(await getAdjacentInvoiceIds(byNumber.docs[1], search, undefined, 'number'), { older: sameDay.id, newer: corrected.id })
    const day = invoiceDateBounds(invoiceHistoryQuery({ from: '2025-12-01' }), MARKET_PROFILES.SA)
    assert.deepEqual((await getInvoiceHistory(search, 1, day)).docs.map(({ id }) => id), [corrected.id, sameDay.id])
    assert.deepEqual(await getAdjacentInvoiceIds(byNumber.docs[0], search, day), { older: sameDay.id, newer: null })

    const byDate = await getInvoiceHistory(search, 1)
    const expectedByDate = [nextDay.id, corrected.id, sameDay.id]
    assert.deepEqual(byDate.docs.map(({ id }) => id), expectedByDate)
    assert.deepEqual((await getInvoices(search, 4)).map(({ id }) => id), expectedByDate)
    assert.deepEqual(await getAdjacentInvoiceIds(byDate.docs[1], search, undefined, 'date'), { older: sameDay.id, newer: nextDay.id })
    assert.equal(await correctHistoricalSaleNumber({
      invoiceId: sameDay.id, originalNumber: sameDay.invoiceNumber, invoiceNumber: 'PAST-20251201-10000',
    }), undefined)
    assert.deepEqual((await getInvoiceHistory(search, 1)).docs.map(({ id }) => id), [nextDay.id, sameDay.id, corrected.id])
  })

  it('interleaves live and paper numbers by local day and numeric sequence across pages', async () => {
    const search = randomUUID()
    const ids: string[] = []
    for (let index = 0; index < 32; index++) {
      const past = index % 2 === 0
      const invoice = await finalizeInvoice({
        idempotencyKey: randomUUID(), invoiceType: past ? 'sales' : 'simplified',
        items: [{ descriptionEnglish: 'Mixed invoice', quantityMilliunits: 1000, unitPriceMinor: 1000,
          vatCategory: 'standard', priceIncludesVat: false }],
      }, {
        entrySource: past ? 'paperBackfill' : 'live',
        issuedAt: new Date(past ? '2025-07-12T21:00:00Z' : '2025-07-13T16:00:00Z'),
        externalReference: search + '-' + index,
      })
      createdInvoiceIds.push(invoice.id)
      ids.unshift(invoice.id)
    }
    const first = await getInvoiceHistory(search, 1)
    const second = await getInvoiceHistory(search, 2)
    assert.deepEqual([...first.docs, ...second.docs].map(({ id }) => id), ids)
    assert.equal((await getAdjacentInvoiceIds(first.docs.at(-1)!, search)).older, second.docs[0].id)
    assert.equal((await getAdjacentInvoiceIds(second.docs[0], search)).newer, first.docs.at(-1)!.id)
  })

  it('paginates more than 100 matching invoices in the same order as Older and Newer', async () => {
    const search = `History & ${randomUUID()}`
    const ids: string[] = []
    for (let index = 0; index < 103; index++) {
      const invoice = await finalizeInvoice({
        idempotencyKey: randomUUID(), invoiceType: 'sales',
        items: [{ descriptionEnglish: 'History item', quantityMilliunits: 1000, unitPriceMinor: 1000,
          vatCategory: 'standard', priceIncludesVat: false }],
      }, {
        entrySource: 'paperBackfill', issuedAtPrecision: 'dateOnly', issuedAt: new Date('2025-08-11T21:00:00Z'),
        externalReference: `${search}-${index}`,
      })
      createdInvoiceIds.push(invoice.id)
      ids.unshift(invoice.id)
    }
    const filter = invoiceHistoryQuery({ q: search, from: '2025-08-12', to: '2025-08-13', page: '2' })
    assert.equal(filter.sort, 'date')
    const dates = invoiceDateBounds(filter, MARKET_PROFILES.SA)
    const pages = await Promise.all([1, 2, 3, 4].map((page) => getInvoiceHistory(search, page, dates)))
    assert.deepEqual(pages.map(({ docs }) => docs.length), [30, 30, 30, 13])
    assert.deepEqual(pages.flatMap(({ docs }) => docs.map(({ id }) => id)), ids)
    assert.equal(pages[0].totalPages, 4)
    assert.equal((await getInvoiceHistory(search, 99)).page, 4)
    assert.equal((await getInvoiceHistory('No matching invoices', 4)).docs.length, 0)
    const first = pages[1].docs[0]
    assert.equal((await getAdjacentInvoiceIds(first, search)).newer, ids[29])
    assert.equal((await getAdjacentInvoiceIds(pages[0].docs[29], search)).older, first.id)
    assert.equal((await getInvoices(undefined, 4)).length, 4)
    const link = new URL(invoiceHistoryHref(filter, first.id), 'http://localhost')
    assert.deepEqual(invoiceHistoryQuery(Object.fromEntries(link.searchParams)), filter)
    assert.equal(invoiceHistoryHref(filter), '/invoices' + link.search)
    const dateFilter = { ...filter, sort: 'number' as const }
    const byDateLink = new URL(invoiceHistoryHref(dateFilter, first.id), 'http://localhost')
    assert.deepEqual(invoiceHistoryQuery(Object.fromEntries(byDateLink.searchParams)), dateFilter)
    assert.deepEqual(invoiceDateBounds(invoiceHistoryQuery({ from: '2025-08-12' }), MARKET_PROFILES.BD), {
      start: '2025-08-11T18:00:00.000Z', end: '2025-08-12T18:00:00.000Z',
    })
    const singleDay = invoiceDateBounds(invoiceHistoryQuery({ from: '2025-08-12' }), MARKET_PROFILES.SA)
    assert.equal((await getInvoiceHistory(search, 1, singleDay)).totalDocs, 103)
    assert.equal((await getAdjacentInvoiceIds(pages[3].docs[12], search, singleDay)).older, null)
    assert.equal((await getInvoiceHistory(search, 1, invoiceDateBounds(invoiceHistoryQuery({ from: '2025-08-11' }), MARKET_PROFILES.SA))).totalDocs, 0)
    for (const page of ['0', '-1', '2.5', 'abc', '99999999999999']) {
      assert.equal(invoiceHistoryQuery({ page }).page, 1)
    }
  })

  it('apportions adjustments across mixed tax lines and keeps free items free', () => {
    const lines = [
      calculateLine({ unitPriceMinor: 10_000, quantityMilliunits: 1_000, vatCategory: 'standard', priceIncludesVat: false }),
      calculateLine({ unitPriceMinor: 7_500, quantityMilliunits: 1_000, vatCategory: 'exempt', priceIncludesVat: false }),
      calculateLine({ unitPriceMinor: 0, quantityMilliunits: 1_000, vatCategory: 'zero', priceIncludesVat: false }),
    ]
    const adjusted = applyInvoiceSubtotal(lines, 17_491)
    assert.deepEqual(adjusted.map(({ netMinor }) => netMinor), [9_995, 7_496, 0])
    assert.deepEqual(adjusted.map(({ totalMinor }) => totalMinor), [11_494, 7_496, 0])
    assert.deepEqual(adjusted.map(invoiceLineAdjustmentMinor), [-6, -4, 0])
    assert.deepEqual(calculateInvoiceTotals(adjusted), { subtotalMinor: 17_491, vatMinor: 1_499, totalMinor: 18_990 })
    assert.equal(calculateInvoiceTotals(applyInvoiceSubtotal([lines[1]], 7_501)).vatMinor, 0)
    assert.throws(() => applyInvoiceSubtotal([lines[2]], 100), /Add a priced item/)
    assert.throws(() => applyInvoiceSubtotal(lines, -1), /valid subtotal/)

    const inclusive = [calculateLine({ unitPriceMinor: 433, quantityMilliunits: 3_000,
      vatCategory: 'standard', priceIncludesVat: true })]
    assert.equal(applyInvoiceSubtotal(inclusive, 1_130), inclusive)
    const increased = applyInvoiceSubtotal(inclusive, 1_131)
    assert.equal(invoiceLineAdjustmentMinor(increased[0]), 2)
    assert.deepEqual(calculateInvoiceTotals(increased), {
      subtotalMinor: 1_131, vatMinor: 170, totalMinor: 1_301,
    })
  })

  it('records an exact line subtotal and recalculates VAT without adjusting other lines', async () => {
    const invoice = await finalizeInvoice({
      idempotencyKey: randomUUID(),
      invoiceType: 'simplified',
      items: [
        { descriptionEnglish: 'Bundle offer', quantityMilliunits: 3_000, unitPriceMinor: 1_000,
          lineSubtotalMinor: 1_501, priceIncludesVat: true, vatCategory: 'standard' },
        { descriptionEnglish: 'Separate item', quantityMilliunits: 1_000, unitPriceMinor: 250,
          priceIncludesVat: false, vatCategory: 'exempt' },
      ],
    })
    createdInvoiceIds.push(invoice.id)
    assert.deepEqual(invoice.items.map(({ quantityMilliunits, unitPriceMinor, netMinor, vatMinor, totalMinor }) =>
      [quantityMilliunits, unitPriceMinor, netMinor, vatMinor, totalMinor]),
    [[3_000, 1_000, 1_501, 225, 1_726], [1_000, 250, 250, 0, 250]])
    assert.equal(invoiceLineAdjustmentMinor(invoice.items[0]), -1_274)
    assert.equal(invoice.totalMinor, 1_976)
    assert.equal(decodeZatcaQr(invoice.qrPayload!).total, '19.76')
  })

  it('defaults a missing standard-invoice address to Riyadh, Saudi Arabia', async () => {
    const invoice = await finalizeInvoice({
      buyer: { name: 'Buyer without an address' },
      idempotencyKey: randomUUID(),
      invoiceType: 'standard',
      items: [
        {
          descriptionEnglish: 'Test item',
          descriptionArabic: 'عنصر اختبار',
          unitPriceMinor: 100,
          quantityMilliunits: 1000,
          vatCategory: 'standard',
          priceIncludesVat: false,
        },
      ],
    })
    createdInvoiceIds.push(invoice.id)

    assert.equal(invoice.buyer?.address, DEFAULT_INVOICE_ADDRESS)
  })

  it('still requires a buyer name for a standard invoice', async () => {
    await assert.rejects(
      finalizeInvoice({
        buyer: { address: DEFAULT_INVOICE_ADDRESS },
        idempotencyKey: randomUUID(),
        invoiceType: 'standard',
        items: [
          {
            descriptionEnglish: 'Test item',
            descriptionArabic: 'عنصر اختبار',
            unitPriceMinor: 100,
            quantityMilliunits: 1000,
            vatCategory: 'standard',
            priceIncludesVat: false,
          },
        ],
      }),
      /buyer name/,
    )
  })

  it('validates a buyer VAT number when one is supplied', async () => {
    await assert.rejects(
      finalizeInvoice({
        buyer: {
          address: 'Riyadh, Saudi Arabia',
          name: 'Registered Buyer',
          vatNumber: '123',
        },
        idempotencyKey: randomUUID(),
        invoiceType: 'standard',
        items: [
          {
            descriptionEnglish: 'Test item',
            descriptionArabic: 'عنصر اختبار',
            unitPriceMinor: 100,
            quantityMilliunits: 1000,
            vatCategory: 'standard',
            priceIncludesVat: false,
          },
        ],
      }),
      /valid 15-digit Saudi buyer VAT number/,
    )
  })
})
