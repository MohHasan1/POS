import config from '@payload-config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, it } from 'node:test'
import { getPayload } from 'payload'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { InventoryReportDocument } from '@/components/products/InventoryReportDocument'
import { dictionaryForLocale } from '@/lib/localization'
import { dateInputToISOString, todayDateInput } from '@/lib/calendar'
import { estimateCartCosts, estimateStockCost } from '@/lib/checkout-cost'
import { cartStockSuggestions } from '@/lib/cart-stock'
import { previewCheckoutPurchase } from '@/lib/checkout-purchase-preview'
import { MARKET_PROFILES } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import { filterInventory, inventoryByCategory, inventoryHref, inventoryQuery, summarizeInventory } from '@/lib/inventory-stats'
import { productCategoryId, uncategorized } from '@/lib/product-categories'
import { formatStockRate, parseStockCostRate, stockRateDecimal } from '@/lib/stock-cost-rate'
import { formatCountCostPerPiece } from '@/lib/stock-count-cost'
import { previewStockCount, stockCountDraft, type StockCountMode } from '@/lib/stock-count'
import { findScan, stockLevel, stockSalePiecesByProduct, stockChargeSchema, stockUnitIdentity, stockUnits, suggestedPurchaseQuantity } from '@/lib/stock'
import { allocateStockCharges } from '@/lib/stock-charges'
import { getMoneyRecord } from '@/services/money-record'
import { updateMoneyEntry } from '@/services/money-entry-edits'
import { correctStockPurchase, previewPurchaseCorrection } from '@/services/purchase-corrections'
import { issueInvoiceCredit } from '@/services/invoice-credits'
import { getBusinessReport } from '@/services/business-reporting'
import { getCheckoutStockCosts } from '@/services/checkout-costs'
import { getInventoryReport, getInventorySnapshot } from '@/services/inventory-stats'
import { finalizeCheckoutSale } from '@/services/checkout-sale'
import { dailyOpeningId } from '@/services/cash-opening'
import { getCashReport, getExpenseCashLinks } from '@/services/cash-report'
import { finalizeInvoice, findByIdempotencyKey } from '@/services/invoices'
import { createMoneyPayment, createMoneyPerson, updateMoneyRecordDetails, voidMoneyPayment } from '@/services/money'
import { getProductBuyingEstimates, getProductBuyingHistory, getProductSellingHistory } from '@/services/product-pricing'
import { createProduct, updateProduct, setProductActive } from '@/services/products'
import { getProductCategories, saveProductCategory, setProductCategoryArchived } from '@/services/product-categories'
import { finalizeInvoiceWithSettlement } from '@/services/sale-settlement'
import { addServiceBoardColumn, createServiceBoardSale, getServiceBoardView, removeServiceBoardColumn } from '@/services/service-board'
import { updateShopSettings } from '@/services/settings'
import { addExistingStock, addExistingStockBatch, adjustStockCount, changeCountHistory, getStockHistory, getStockProduct, getStockPurchase, getStockPurchaseBalances, getStockPurchases, getVisibleStockCountTotal, saveStockSettings, updateStockThreshold } from '@/services/stock'
import { correctCountCosts, getMissingCountCosts } from '@/services/stock-count-cost'
import { getCountPurgeCandidates, purgeCountHistory } from '@/services/stock-count-purge'
import { getRestockPrices, postStockPurchase } from '@/services/stock-purchases'
import { getDailyStockPayments } from '@/services/stock-payments'
import { createSplitPayment } from '@/services/money-split-payments'
import { addMoneyAmount } from '@/services/money-additions'
import { createStockUnitDefinition, getStockUnitDefinitions, setStockUnitDefinitionArchived } from '@/services/stock-unit-definitions'

describe('retail stock and supplier purchases', () => {
  const products: string[] = []
  const people: string[] = []
  const categoryIds: string[] = []
  const boardColumns: string[] = []
  const pack = randomUUID()

  async function getPackDefinition() {
    return (await getStockUnitDefinitions()).find(({ name, pieces }) => name === 'Pack of 10' && pieces === 10)
      ?? createStockUnitDefinition({ name: 'Pack of 10', pieces: 10 })
  }

  async function configure(country: 'BD' | 'SA') {
    await updateShopSettings({
      countryCode: country, businessAddress: country === 'BD' ? 'Dhaka' : 'Riyadh',
      sellerNameEnglish: 'Stock fixture', sellerNameArabic: 'متجر الاختبار', vatNumber: '310000000000003',
    })
    return MARKET_PROFILES[country]
  }

  async function newProduct(name: string) {
    const created = await createProduct({
      nameEnglish: name, priceMinor: 12_000, priceIncludesVat: false, unitCostMinor: 4_000, vatCategory: 'standard',
    })
    products.push(created.id)
    assert.equal(created.trackStock, false)
    return created
  }

  async function enable(productId: string, packOnly = false, packKey = pack) {
    const definition = await getPackDefinition()
    const useTestBarcodes = packKey === pack
    return saveStockSettings({ productId, trackStock: true, lowStockThreshold: 2, units: [
      { key: 'piece', definitionId: 'piece', buy: true, sell: !packOnly, priceMinor: 12_000, fallbackCostMinor: 4_000, externalCode: useTestBarcodes ? '248001' : undefined },
      { key: packKey, definitionId: definition.id, buy: true, sell: true, priceMinor: 95_000, fallbackCostMinor: 40_000, externalCode: useTestBarcodes ? '248010' : undefined },
    ] })
  }

  async function newPerson(name: string) {
    const person = await createMoneyPerson({ name })
    people.push(person.id)
    return person
  }

  afterEach(async () => {
    const db = await getPayload({ config })
    for (const id of boardColumns.splice(0)) await removeServiceBoardColumn(id)
    await db.delete({ collection: 'stock-cost-corrections', where: { product: { in: products } } })
    await db.delete({ collection: 'stock-movements', where: { product: { in: products } } })
    const { docs: purchases } = await db.find({
      collection: 'stock-purchases', depth: 0, pagination: false, where: { 'items.product': { in: products } },
    })
    const { docs: invoices } = await db.find({
      collection: 'invoices', depth: 0, pagination: false, where: { 'items.product': { in: products } },
    })
    const { docs: accounts } = await db.find({
      collection: 'money-accounts', depth: 0, pagination: false, where: { person: { in: people } },
    })
    for (const account of accounts) {
      await db.delete({ collection: 'money-additions', where: { account: { equals: account.id } } })
      const { docs: payments } = await db.find({ collection: 'money-payments', depth: 0, pagination: false, where: { account: { equals: account.id } } })
      for (const { id } of payments) await db.delete({ collection: 'cash-ledger', where: { source: { equals: 'payment:' + id } } })
      await db.delete({ collection: 'money-payments', where: { account: { equals: account.id } } })
      await db.delete({ collection: 'money-accounts', id: account.id })
    }
    for (const { id } of invoices) {
      await db.delete({ collection: 'invoice-cost-overrides', where: { invoice: { equals: id } } })
      const { docs: notes } = await db.find({ collection: 'invoice-credit-notes', depth: 0, where: { invoice: { equals: id } } })
      for (const note of notes) {
        await db.delete({ collection: 'cash-ledger', where: { source: { equals: 'creditVat:' + note.id } } })
        await db.delete({ collection: 'invoice-credit-notes', id: note.id })
      }
      await db.delete({ collection: 'cash-ledger', where: { source: { equals: 'sale:' + id } } })
      await db.delete({ collection: 'invoices', id })
    }
    for (const { id } of purchases) {
      await db.delete({ collection: 'stock-purchase-revisions', where: { purchase: { equals: id } } })
      const { docs: charges } = await db.find({ collection: 'expenses', depth: 0, where: { stockPurchase: { equals: id } } })
      for (const charge of charges) {
        await db.delete({ collection: 'cash-ledger', where: { source: { equals: 'expense:' + charge.id } } })
        await db.delete({ collection: 'expenses', id: charge.id })
      }
      await db.delete({ collection: 'cash-ledger', where: { source: { equals: 'stockPurchase:' + id } } })
      await db.delete({ collection: 'stock-purchases', id })
    }
    for (const id of products.splice(0)) await db.delete({ collection: 'products', id })
    for (const id of categoryIds.splice(0)) await db.delete({ collection: 'product-categories', id })
    for (const id of people.splice(0)) await db.delete({ collection: 'money-people', id })
    await configure('SA')
  })

  it('splits shared charges by distinct product and specific charges by pieces within each product', () => {
    const first = { productId: 'first', quantity: 1, piecesPerUnit: 1 }
    const second = { productId: 'second', quantity: 100, piecesPerUnit: 1 }
    assert.deepEqual(allocateStockCharges([first, second], [{ amountMinor: 101 }]), [51, 50])
    assert.deepEqual(allocateStockCharges([first, second, { ...first, productId: 'third' }], [{ amountMinor: 2 }]), [1, 1, 0])
    const pack = { ...first, piecesPerUnit: 9 }
    assert.deepEqual(allocateStockCharges([first, second, pack], [
      { amountMinor: 100 }, { productId: 'first', amountMinor: 30 }, { productId: 'second', amountMinor: 10 },
    ]), [8, 60, 72])
    assert.throws(() => allocateStockCharges([first], [{ amountMinor: 100, productId: 'missing' }]), /on this purchase/)
  })

  it('keeps product charges separate from supplier debt and updates expense links and stock on correction', async () => {
    const market = await configure('SA')
    const supplier = await newPerson('Product fees supplier')
    const first = await enable((await newProduct('First product')).id)
    const second = await enable((await newProduct('Second product')).id, false, randomUUID())
    const before = await getCashReport({ period: 'today' }, market, 1)
    const request = {
      id: randomUUID(), supplierId: supplier.id, paymentMode: 'later' as const,
      items: [
        { productId: first.id, unitKey: 'piece', quantity: 1, unitPriceMinor: 1_150, excludedVatMinor: 150 },
        { productId: second.id, unitKey: 'piece', quantity: 10, unitPriceMinor: 2_000 },
      ],
      charges: [
        { id: randomUUID(), description: 'Transport', amountMinor: 1_000, method: 'cash' as const, paidOn: todayDateInput(market) },
        { id: randomUUID(), description: 'Handling', amountMinor: 300, productId: first.id, method: 'unpaid' as const },
      ],
    }
    assert.equal(stockChargeSchema.safeParse({ ...request.charges[0], method: null }).success, false)
    await assert.rejects(postStockPurchase({ ...request, charges: [{ ...request.charges[0], productId: randomUUID() }] }), /on this purchase/)
    assert.equal((await getStockProduct(first.id))?.stockOnHand, first.stockOnHand)
    const record = await postStockPurchase(request)
    assert.deepEqual(record.items.map(({ chargeMinor }) => chargeMinor), [800, 500])
    const { account, charges, remaining } = (await getStockPurchase(record.id))!
    assert.equal(remaining, 21_150)
    assert.equal((await getMoneyRecord(account!.id))?.view.remainingMinor, 21_150)
    assert.equal(charges.find(({ name }) => name === 'Handling')?.chargeProduct, first.id)
    assert.equal(charges.find(({ name }) => name === 'Transport')?.chargeProduct ?? null, null)
    const cash = (await getCashReport({ period: 'today' }, market, 1)).activity.breakdown
    assert.equal(cash.expensesPaid.cashMinor - before.activity.breakdown.expensesPaid.cashMinor, -1_000)
    const correction = {
      purchaseId: record.id, expectedUpdatedAt: record.updatedAt, requestId: randomUUID(), supplierId: supplier.id,
      supplierRecordId: account!.id, items: request.items.map((row, index) => ({ ...row, id: record.items[index].id! })),
      charges: [request.charges[0], { ...request.charges[1], amountMinor: 700, productId: second.id }],
    }
    const preview = await previewPurchaseCorrection(correction)
    await correctStockPurchase(correction, preview.fingerprint)
    const updated = (await getStockPurchase(record.id))!
    assert.deepEqual(updated.record.items.map(({ chargeMinor }) => chargeMinor), [500, 1_200])
    assert.equal(updated.remaining, 21_150)
    assert.equal(updated.charges.find(({ name }) => name === 'Handling')?.chargeProduct, second.id)
    const estimates = await getProductBuyingEstimates([first, second])
    assert.equal(estimates[first.id].piece.amountMinor, 1_500)
    assert.equal(estimates[second.id].piece.amountMinor, 2_120)
  })

  it('deducts only the eligible part of a mixed supplier payment and rechecks it on void', async () => {
    const market = await configure('SA')
    const product = await enable((await newProduct('Mixed profit')).id)
    const supplier = await createMoneyPerson({ name: 'Mixed supplier' })
    people.push(supplier.id)
    const today = todayDateInput(market)
    const purchase = await postStockPurchase({
      id: randomUUID(), supplierId: supplier.id, paymentMode: 'later',
      items: [{ productId: product.id, unitKey: 'piece', quantity: 1, unitPriceMinor: 10_000 }],
    })
    const { account } = (await getStockPurchase(purchase.id))!
    assert(account)
    await addMoneyAmount({
      accountId: account.id, idempotencyKey: randomUUID(), amountMinor: 5_000, entryDate: today, description: 'Delivery service',
    })
    const payment = { accountId: account.id, paymentDate: today, paymentMethod: 'cash' as const }
    const first = await createMoneyPayment({ ...payment, idempotencyKey: randomUUID(), amountMinor: 5_000, affectsProfit: false })
    const mixed = {
      ...payment, idempotencyKey: randomUUID(), amountMinor: 10_000, registerMinor: 4_000, affectsProfit: true,
    }
    await assert.rejects(createMoneyPayment({ ...mixed, expectedEligibleMinor: 10_000 }), /eligible for profit/)
    const before = await getBusinessReport({ period: 'today' })
    const paid = await createMoneyPayment({ ...mixed, expectedEligibleMinor: 5_000 })
    assert.equal(paid.profitExpenseMinor, 5_000)
    const report = await getBusinessReport({ period: 'today' })
    assert.equal(report.summary.recordExpenseMinor - before.summary.recordExpenseMinor, 5_000)
    assert.equal(report.profitBySource.cashMinor - before.profitBySource.cashMinor, -2_000)
    assert.equal(report.profitBySource.otherMinor - before.profitBySource.otherMinor, -3_000)
    await voidMoneyPayment(first.id, 'Duplicate')
    const revised = await getMoneyRecord(account.id)
    assert.equal(revised?.view.payments.find(({ id }) => id === paid.id)?.profitExpenseMinor, 0)
    assert.equal((await getBusinessReport({ period: 'today' })).summary.recordExpenseMinor, before.summary.recordExpenseMinor)
  })

  it('reopens a paid supplier record, preserves delivery payments and excludes selected money out', async () => {
    const market = await configure('BD')
    const today = todayDateInput(market)
    const product = await enable((await newProduct('BD delivery')).id)
    const supplier = await newPerson('BD supplier')
    const other = await newPerson('Other supplier')
    const before = await getCashReport({ period: 'today' }, market, 1)
    const initial = { id: randomUUID(), paymentMode: 'paid' as const, paymentAccount: 'cash' as const, supplierId: supplier.id,
      items: [{ productId: product.id, unitKey: 'piece', quantity: 2, unitPriceMinor: 1_000 }] }
    const first = await postStockPurchase(initial)
    const account = (await getStockPurchase(first.id))!.account!
    const secondInput = { ...initial, id: randomUUID(), supplierRecordId: account.id, paymentMode: 'partial' as const, paidMinor: 500,
      countInMoneyOut: false, charges: [{ id: randomUUID(), description: 'Transport', amountMinor: 200, method: 'bank' as const, paidOn: today }] }
    await assert.rejects(postStockPurchase({ ...secondInput, supplierId: other.id }), /supplier record/)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 2)
    const second = await postStockPurchase(secondInput)
    await postStockPurchase(secondInput)
    assert.equal((await getStockPurchase(second.id))?.remaining, 1_500)
    assert.equal((await getStockPurchase(first.id))?.remaining, 0)
    const record = (await getMoneyRecord(account.id))!
    assert.equal(record.view.remainingMinor, 1_500)
    assert.equal(record.view.additions.length, 1)
    assert.equal(moneyRelationId(record.view.additions[0].stockPurchase), second.id)
    const entry = record.view.additions[0]
    await assert.rejects(updateMoneyEntry({ kind: 'addition', accountId: account.id, id: entry.id,
      expectedUpdatedAt: entry.updatedAt, amountMinor: 100, description: 'Wrong' }), /purchase page/)
    await updateMoneyEntry({ kind: 'addition', accountId: account.id, id: entry.id,
      expectedUpdatedAt: entry.updatedAt, amountMinor: entry.amountMinor, description: 'Second delivery' })
    const updatedRecord = (await getMoneyRecord(account.id))!
    assert.equal(updatedRecord.view.additions[0].description, 'Second delivery')
    assert.equal(updatedRecord.view.remainingMinor, 1_500)
    assert.equal((await getStockPurchase(second.id))?.record.totalMinor, 2_000)
    const payment = record.view.payments.find((item) => item.stockPurchase === second.id)!
    assert.equal(payment.excludeFromCash, true)
    const cash = (await getCashReport({ period: 'today' }, market, 1)).activity.breakdown
    assert.equal(cash.stockPurchasesPaid.cashMinor - before.activity.breakdown.stockPurchasesPaid.cashMinor, -2_000)
    assert.equal(cash.expensesPaid.bankMinor - before.activity.breakdown.expensesPaid.bankMinor, -200)
    assert.equal((await getDailyStockPayments(market, today)).filter((row) => row.purchaseId === second.id).length, 0)
    assert.equal((await getProductBuyingEstimates([product]))[product.id].piece.amountMinor, 1_050)
    assert.equal((await getRestockPrices([product]))[stockUnitIdentity(product.id, 'piece')], 1_000)
    const report = (await getBusinessReport({ period: 'today' })).summary
    assert.equal(report.expenseMinor, 0)
    assert.equal(report.moneyPaidMinor, 2_000)
    await updateMoneyEntry({ kind: 'payment', accountId: account.id, id: payment.id, expectedUpdatedAt: payment.updatedAt,
      amountMinor: 500, description: '', countInMoneyOut: true })
    assert.equal((await getDailyStockPayments(market, today)).find(({ purchaseId }) => purchaseId === second.id)?.amountMinor, 500)
    const edited = { purchaseId: second.id, expectedUpdatedAt: second.updatedAt, requestId: randomUUID(),
      supplierId: supplier.id, supplierRecordId: account.id, charges: secondInput.charges,
      items: [{ ...initial.items[0], id: second.items[0].id!, unitPriceMinor: 100 }] }
    await assert.rejects(previewPurchaseCorrection(edited), /Correct the payment/)
    assert.equal((await getStockPurchase(second.id))?.remaining, 1_500)
  })

  it('updates only the linked lot, protects the reviewed state and moves unpaid purchases between suppliers', async () => {
    await configure('SA')
    const product = await enable((await newProduct('Corrected quantity')).id)
    const supplier = await newPerson('Original supplier')
    const other = await newPerson('Correct supplier')
    const item = { productId: product.id, unitKey: 'piece', quantity: 10, unitPriceMinor: 1_000 }
    const request = { id: randomUUID(), paymentMode: 'later' as const, supplierId: supplier.id, items: [item] }
    const first = await postStockPurchase(request)
    const account = (await getStockPurchase(first.id))!.account!
    const second = await postStockPurchase({ ...request, id: randomUUID(), supplierId: other.id, items: [{ ...item, quantity: 5 }] })
    const destination = (await getStockPurchase(second.id))!.account!
    const input = { purchaseId: first.id, expectedUpdatedAt: first.updatedAt, requestId: randomUUID(),
      supplierId: other.id, supplierRecordId: destination.id, items: [{ ...item, id: first.items[0].id!, quantity: 8 }] }
    const stale = await previewPurchaseCorrection(input)
    await finalizeInvoice({ idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 4_000, unitPriceMinor: 12_000 }],
    }, { cashAccount: 'cash' })
    await assert.rejects(correctStockPurchase(input, stale.fingerprint), /changed/)
    const preview = await previewPurchaseCorrection(input)
    assert.equal(preview.stock[0].onHand, 9)
    await correctStockPurchase(input, preview.fingerprint)
    const updated = (await getStockPurchase(first.id))!
    assert.equal(updated.account?.id, destination.id)
    assert.equal(updated.remaining, 8_000)
    assert.equal((await getMoneyRecord(account.id))?.view.derivedStatus, 'voided')
    assert.equal((await getMoneyRecord(destination.id))?.view.remainingMinor, 13_000)
    const history = await getStockHistory({ product: product.id, page: 1 })
    assert.deepEqual(history.docs.map(({ balancePieces }) => balancePieces), [9, 13, 8])
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 9)
    const payment = await createMoneyPayment({ accountId: destination.id, paymentDate: todayDateInput(MARKET_PROFILES.SA),
      paymentMethod: 'cash', amountMinor: 6_000, idempotencyKey: randomUUID() })
    assert.equal((await getStockPurchase(second.id))?.remaining, 0)
    assert.equal((await getStockPurchase(first.id))?.remaining, 7_000)
    await updateMoneyEntry({ kind: 'payment', accountId: destination.id, id: payment.id, expectedUpdatedAt: payment.updatedAt,
      amountMinor: payment.amountMinor, description: '', countInMoneyOut: false })
    const daily = await getDailyStockPayments(MARKET_PROFILES.SA, todayDateInput(MARKET_PROFILES.SA))
    assert.equal(daily.some((row) => row.purchaseId === first.id || row.purchaseId === second.id), false)
    assert.equal((await getStockPurchase(first.id))?.remaining, 7_000)
  })

  it('edits a supplier purchase date and ledger descriptions without moving payment dates or stock', async () => {
    const market = await configure('SA')
    const supplier = await newPerson('Dated supplier')
    const product = await enable((await newProduct('Dated items')).id)
    const item = { productId: product.id, unitKey: 'piece', quantity: 2, unitPriceMinor: 1_000 }
    const first = await postStockPurchase({
      id: randomUUID(), supplierId: supplier.id, paymentMode: 'later', supplierDate: '2025-05-01', items: [item],
    })
    const account = (await getStockPurchase(first.id))!.account!
    assert.equal(account.recordDate, dateInputToISOString('2025-05-01', market))
    await updateMoneyEntry({ kind: 'opening', accountId: account.id, id: account.id, expectedUpdatedAt: account.updatedAt,
      amountMinor: account.originalAmountMinor, description: 'First delivery' })
    const second = await postStockPurchase({
      id: randomUUID(), supplierId: supplier.id, supplierRecordId: account.id, paymentMode: 'paid',
      paymentAccount: 'cash', supplierDate: '2025-05-04', items: [item],
    })
    const record = (await getMoneyRecord(account.id))!
    const entry = record.view.additions[0]
    assert.equal(entry.entryDate, dateInputToISOString('2025-05-04', market))
    await updateMoneyEntry({ kind: 'addition', accountId: account.id, id: entry.id,
      expectedUpdatedAt: entry.updatedAt, amountMinor: entry.amountMinor, description: 'Second delivery' })
    const correction = {
      purchaseId: second.id, expectedUpdatedAt: second.updatedAt, requestId: randomUUID(),
      supplierId: supplier.id, supplierRecordId: account.id, supplierDate: '2025-05-02',
      items: [{ ...item, id: second.items[0].id! }],
    }
    await assert.rejects(previewPurchaseCorrection({ ...correction, supplierDate: '2025-04-30' }), /record date/)
    const preview = await previewPurchaseCorrection(correction)
    await correctStockPurchase(correction, preview.fingerprint)
    const revised = (await getMoneyRecord(account.id))!
    assert.equal(revised.view.account.note, 'First delivery')
    assert.equal(revised.view.additions[0].description, 'Second delivery')
    assert.equal(revised.view.additions[0].entryDate, dateInputToISOString('2025-05-02', market))
    assert.equal(revised.view.payments[0].paymentDate, record.view.payments[0].paymentDate)
    assert.equal((await getStockPurchase(second.id))?.record.postedAt, second.postedAt)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 4)
  })

  it('corrects stock, sold costs, returns and resale without changing issued customer documents', async () => {
    const market = await configure('SA')
    const product = await enable((await newProduct('Corrected stock')).id)
    const request = { id: randomUUID(), paymentMode: 'paid' as const, paymentAccount: 'cash' as const,
      items: [{ productId: product.id, unitKey: 'piece', quantity: 10, unitPriceMinor: 1_150, excludedVatMinor: 1_500 }] }
    const purchase = await postStockPurchase(request)
    const sell = (quantity: number) => finalizeInvoice({ idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, stockUnitKey: 'piece', quantityMilliunits: quantity * 1_000, unitPriceMinor: 12_000 }],
    }, { cashAccount: 'cash' })
    const sale = await sell(4)
    const credit = await issueInvoiceCredit({ invoiceId: sale.id, requestId: randomUUID(), kind: 'return', reason: 'إرجاع',
      items: [{ invoiceItemId: sale.items[0].id!, quantityMilliunits: 1_000, restock: true }] })
    await sell(7)
    const before = await getBusinessReport({ period: 'today' })
    const input = {
      purchaseId: purchase.id, expectedUpdatedAt: purchase.updatedAt, requestId: randomUUID(),
      items: [{ ...request.items[0], id: purchase.items[0].id!, unitPriceMinor: 1_250 }],
      charges: [{ id: randomUUID(), amountMinor: 1_000, description: 'Loading', method: 'unpaid' as const }],
    }
    await assert.rejects(previewPurchaseCorrection({ ...input, items: [{ ...input.items[0], quantity: 3 }] }), /pieces already used/)
    const preview = await previewPurchaseCorrection(input)
    assert.equal(preview.profitChange, -2_000)
    await assert.rejects(correctStockPurchase(input, preview.fingerprint), /Confirm/)
    const confirmed = { ...input, confirmDirectPayment: true }
    await correctStockPurchase(confirmed, preview.fingerprint)
    await correctStockPurchase(confirmed, preview.fingerprint)
    const after = await getBusinessReport({ period: 'today' })
    assert.equal(after.summary.directCostMinor - before.summary.directCostMinor, 2_000)
    assert.equal(after.summary.expenseMinor, before.summary.expenseMinor)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 0)
    assert.equal((await getStockPurchase(purchase.id))?.charges.length, 1)
    const db = await getPayload({ config })
    assert.equal((await db.findByID({ collection: 'invoices', id: sale.id })).items[0].cost?.totalCostMinor, 4_000)
    assert.equal((await db.findByID({ collection: 'invoice-credit-notes', id: credit.id })).items[0].stockCostMinor, 1_000)
    assert.equal((await getDailyStockPayments(market, todayDateInput(market))).find(({ purchaseId }) => purchaseId === purchase.id)?.amountMinor, 12_500)
    await assert.rejects(previewPurchaseCorrection({ ...input, requestId: randomUUID() }), /purchase changed/)
  })

  it('calculates set, add and remove previews in pieces and blocks invalid balances', () => {
    const preview = (mode: StockCountMode, quantity: string, onHand = 25, piecesPerUnit = 1) =>
      previewStockCount(onHand, { ...stockCountDraft(mode, onHand), quantity }, piecesPerUnit)
    assert.deepEqual(stockCountDraft('set', 25), { mode: 'set', quantity: '25', unitKey: 'piece' })
    assert.deepEqual(stockCountDraft('add', 25), { mode: 'add', quantity: '', unitKey: 'piece' })
    assert.deepEqual(preview('set', '0'), { status: 'ready', countedPieces: 0, change: -25 })
    assert.deepEqual(preview('add', '2', 25, 12), { status: 'ready', countedPieces: 49, change: 24 })
    assert.deepEqual(preview('remove', '2', 25, 12), { status: 'ready', countedPieces: 1, change: -24 })
    assert.equal(preview('set', '25').status, 'unchanged')
    assert.equal(preview('remove', '3', 25, 12).status, 'insufficient')
    assert.equal(preview('remove', '1', 0).status, 'insufficient')
    assert.equal(preview('remove', '1', -3).status, 'insufficient')
    assert.equal(preview('add', '2', -3).status, 'belowZero')
    assert.deepEqual(preview('add', '3', -3), { status: 'ready', countedPieces: 0, change: 3 })
    assert.equal(preview('add', '1', 1_000_000_000).status, 'invalid')
    for (const mode of ['set', 'add', 'remove'] as const) {
      assert.equal(preview(mode, '').status, 'empty')
      assert.equal(preview(mode, '-1').status, 'invalid')
      assert.equal(preview(mode, '1.5').status, 'invalid')
    }
    assert.equal(preview('add', '0').status, 'invalid')
    assert.equal(preview('remove', '0').status, 'invalid')
  })

  it('posts a converted count once and prices only the added pieces in the chosen cost unit', async () => {
    const product = await enable((await newProduct('Count adjustment modes')).id)
    const opening = await adjustStockCount({
      id: randomUUID(), productId: product.id, countedPieces: 25, expectedRevision: 0, note: 'Opening',
    })
    const add = previewStockCount(opening.balancePieces, { mode: 'add', quantity: '2', unitKey: pack }, 10)
    assert.equal(add.status, 'ready')
    const request = {
      id: randomUUID(), productId: product.id, countedPieces: add.countedPieces, expectedRevision: opening.sequence,
      note: 'Two packs', costUnitKey: 'piece', unitCostMinor: 350,
    }
    const added = await adjustStockCount(request)
    assert.deepEqual([added.quantityPieces, added.balancePieces, added.costMinor], [20, 45, 7000])
    assert.equal((await adjustStockCount(request)).id, added.id)
    await assert.rejects(adjustStockCount({ ...request, id: randomUUID() }), /Stock changed/)
    const remove = previewStockCount(added.balancePieces, { mode: 'remove', quantity: '1', unitKey: pack }, 10)
    assert.equal(remove.status, 'ready')
    const removed = await adjustStockCount({
      id: randomUUID(), productId: product.id, countedPieces: remove.countedPieces,
      expectedRevision: added.sequence, note: 'One pack removed',
    })
    assert.deepEqual([removed.quantityPieces, removed.balancePieces, removed.costMinor], [-10, 35, 40_000])
    assert.equal((await getStockHistory({ product: product.id, page: 1 })).totalDocs, 3)
  })

  it('updates the minimum in pieces without changing quantities, units, prices or stock history', async () => {
    const { id } = await newProduct('Minimum stock')
    const setMinimum = (lowStockThreshold: number | null) => updateStockThreshold({ productId: id, lowStockThreshold })
    await assert.rejects(setMinimum(10), /stock tracking/)
    await enable(id)
    await adjustStockCount({ id: randomUUID(), productId: id, expectedRevision: 0, countedPieces: 10, note: 'Opening' })
    const before = await getStockProduct(id)
    assert.ok(before)
    assert.equal(stockLevel(before), 'inStock')
    await setMinimum(10)
    const low = await getStockProduct(id)
    assert.ok(low)
    assert.equal(stockLevel(low), 'low')
    assert.equal(low.stockOnHand, before.stockOnHand)
    assert.equal(low.stockRevision, before.stockRevision)
    assert.equal(low.priceMinor, before.priceMinor)
    assert.deepEqual(low.stockUnits, before.stockUnits)
    assert.equal((await getStockHistory({ product: id, page: 1 })).totalDocs, 1)
    await assert.rejects(setMinimum(-1))
    await assert.rejects(setMinimum(1.5))
    await setMinimum(0)
    assert.equal((await getStockProduct(id))?.lowStockThreshold, 0)
    await setMinimum(null)
    const cleared = await getStockProduct(id)
    assert.ok(cleared)
    assert.equal(cleared.lowStockThreshold, null)
    assert.equal(stockLevel(cleared), 'inStock')
    await setProductActive(id, false)
    await assert.rejects(setMinimum(10), /active product/)
  })

  it('manages categories, prevents duplicates and preserves archived assignments until changed', async () => {
    const category = await saveProductCategory({ name: '  Clothes  ', code: ' cloth ', description: ' Clothing and textiles ' })
    categoryIds.push(category.id)
    assert.equal(category.name, 'Clothes')
    assert.equal(category.code, 'CLOTH')
    assert.equal(category.description, 'Clothing and textiles')
    await assert.rejects(saveProductCategory({ name: 'clothes' }), /already exists/)
    await assert.rejects(saveProductCategory({ name: 'Duplicate code', code: 'cloth' }), /already exists/)
    await assert.rejects(saveProductCategory({ name: 'Invalid description', description: 'x'.repeat(501) }))
    const input = { nameEnglish: 'Category fixture', priceMinor: 1000, priceIncludesVat: false, vatCategory: 'exempt' as const }
    const product = await createProduct({ ...input, category: category.id })
    products.push(product.id)
    assert.equal(productCategoryId(product.category), category.id)
    await setProductCategoryArchived(category.id, true)
    await assert.rejects(createProduct({ ...input, category: category.id }), /active product category/)
    const updated = await updateProduct(product.id, { ...input, category: category.id })
    assert.equal(productCategoryId(updated.category), category.id)
    assert.equal(productCategoryId((await updateProduct(product.id, input)).category), category.id)
    const renamed = await saveProductCategory({ id: category.id, name: 'Clothing' })
    assert.equal(renamed.code, 'CLOTH')
    assert.equal(renamed.description, 'Clothing and textiles')
    assert((await getProductCategories()).some((row) => row.id === category.id && row.name === 'Clothing' && row.archived))
    await setProductCategoryArchived(category.id, false)
    const cleared = await saveProductCategory({ id: category.id, name: 'Clothing', code: '', description: '' })
    assert.equal(cleared.code, null)
    assert.equal(cleared.description, null)
    assert.equal(productCategoryId((await updateProduct(product.id, { ...input, category: null })).category), undefined)
    assert.equal(productCategoryId((await updateProduct(product.id, { ...input, category: category.id })).category), category.id)
  })

  it('prints all matching inventory across pages with the selected filters, status and value warnings', async () => {
    const market = await configure('SA')
    const category = await saveProductCategory({ name: 'Print category' })
    categoryIds.push(category.id)
    const product = await createProduct({
      nameEnglish: 'Print test', category: category.id, priceMinor: 1000, priceIncludesVat: false,
      vatCategory: 'standard', trackStock: true,
    })
    products.push(product.id)
    await adjustStockCount({ id: randomUUID(), productId: product.id, expectedRevision: 0, countedPieces: 3, note: 'Unpriced' })
    const row = (await getInventorySnapshot(market, product.id)).rows[0]
    const filter = inventoryQuery({ q: 'Print test', category: category.id, level: 'missingCost', sort: 'quantity', page: '2' })
    const printUrl = new URL(inventoryHref(filter, true), 'http://localhost')
    assert.equal(printUrl.pathname, '/products/stats/print')
    assert.equal(printUrl.searchParams.has('page'), false)
    assert.deepEqual(inventoryQuery(Object.fromEntries(printUrl.searchParams)), { ...filter, page: 1 })
    const rows = Array.from({ length: 31 }, (_, i) => ({
      ...row, product: { ...row.product, id: randomUUID(), nameEnglish: 'Print test #' + (i + 1) },
    }))
    const report = { ...await getInventoryReport(filter), rows, totalProducts: rows.length }
    const html = renderToStaticMarkup(createElement(InventoryReportDocument, {
      report, dictionary: dictionaryForLocale('en'), locale: 'en',
    }))
    assert.equal(html.match(/Print test #\d+/g)?.length, 31)
    assert.match(html, /Print category/)
    assert.match(html, /3 pieces lack cost data/)
    assert.match(html, /Known stock buying value/)
    assert.match(html, /Highest stock quantity/)
    assert.match(html, /93/)
    assert.match(html, /Buying price/)
    assert.match(html, /Selling price/)
    assert.equal(html.match(/SAR\s*10\.00/g)?.length, 31)
    assert.match(html, /Missing buying costs · 31/)
  })

  it('values remaining FIFO stock by category using default selling units and excluding VAT', async () => {
    const market = await configure('SA')
    const category = await saveProductCategory({ name: 'Inventory category' })
    categoryIds.push(category.id)
    const definition = await getPackDefinition()
    const product = await createProduct({
      nameEnglish: 'Valued inventory', category: category.id, priceMinor: 11500,
      priceIncludesVat: true, vatCategory: 'standard',
    })
    products.push(product.id)
    await saveStockSettings({
      productId: product.id, trackStock: true, units: [
        { key: pack, definitionId: definition.id, buy: true, sell: true, priceMinor: 11500, fallbackCostMinor: 6000 },
        { key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 1200 },
      ],
    })
    const count = await adjustStockCount({
      id: randomUUID(), productId: product.id, expectedRevision: 0, countedPieces: 12, note: 'Initial count',
    })
    await postStockPurchase({
      id: randomUUID(), paymentMode: 'paid', paymentAccount: 'cash',
      items: [{ productId: product.id, unitKey: pack, quantity: 2, unitPriceMinor: 11500, excludedVatMinor: 3000 }],
    })
    const invoice = await finalizeInvoice({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, stockUnitKey: pack, quantityMilliunits: 1000, unitPriceMinor: 11500 }],
    }, { cashAccount: 'cash' })
    assert.equal(invoice.items[0].cost?.totalCostMinor, 10000)
    assert.equal(invoice.items[0].cost?.stockCostMinor, 6000)
    await changeCountHistory({ productId: product.id, movementId: count.id, deleted: true })
    await setProductActive(product.id, false)
    const row = (await getInventorySnapshot(market, product.id)).rows[0]
    assert.deepEqual([row.pieces, row.stockCostMinor, row.sellingValueMinor, row.grossProfitMinor, row.missingCostPieces],
      [22, 21200, 22000, 800, 0])
    assert.equal(row.product.active, false)
    const report = await getInventoryReport(inventoryQuery({ category: category.id }))
    const html = renderToStaticMarkup(createElement(InventoryReportDocument, {
      report, dictionary: dictionaryForLocale('en'), locale: 'en',
    }))
    assert.match(html, /Pack of 10 \(10 pieces\)/)
    assert.match(html, /Default sale unit/)
    assert.match(html, /2 × Pack of 10 \(10 pieces\) \+ 2 pieces/)
    assert.match(html, /SAR\s*100\.00.*Same unit/)
    assert.match(html, /SAR\s*115\.00.*incl\. VAT/)
    assert.match(html, /SAR\s*10\.00.*All purchases/)
    assert.match(html, /SAR\s*12\.00.*incl\. VAT/)
    assert.match(html, /SAR\s*212\.00/)
    assert.match(html, /SAR\s*220\.00/)
    assert.match(html, /100\.0%/)

    const unknown = await createProduct({
      nameEnglish: 'Unpriced inventory', category: category.id, priceMinor: 1000,
      priceIncludesVat: false, vatCategory: 'exempt', trackStock: true,
    })
    products.push(unknown.id)
    await adjustStockCount({ id: randomUUID(), productId: unknown.id, expectedRevision: 0, countedPieces: 4, note: 'Unpriced count' })
    const unknownRow = (await getInventorySnapshot(market, unknown.id)).rows[0]
    assert.equal(unknownRow.missingCostPieces, 4)
    assert.equal(unknownRow.grossProfitMinor, null)
    const negative = await createProduct({ nameEnglish: 'Negative inventory', priceMinor: 1500, priceIncludesVat: false, vatCategory: 'exempt', trackStock: true })
    products.push(negative.id)
    await finalizeInvoice({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: negative.id, stockUnitKey: 'piece', quantityMilliunits: 1000, unitPriceMinor: 1500 }],
    })
    const negativeRow = (await getInventorySnapshot(market, negative.id)).rows[0]
    assert.deepEqual([negativeRow.onHand, negativeRow.pieces, negativeRow.stockCostMinor, negativeRow.sellingValueMinor], [-1, 0, 0, 0])
    assert.equal(negativeRow.category, uncategorized)
    const rows = [unknownRow, negativeRow, row]
    const filter = inventoryQuery({ category: category.id })
    assert.deepEqual(filterInventory(rows, filter).map(({ product }) => product.id), [product.id, unknown.id])
    assert.deepEqual(filterInventory(rows, { ...filter, level: 'missingCost' }).map(({ product }) => product.id), [unknown.id])
    const summary = summarizeInventory(rows)
    assert.deepEqual([summary.pieces, summary.stockCostMinor, summary.sellingValueMinor, summary.grossProfitMinor, summary.negative],
      [26, 21200, 26000, null, 1])
    assert.equal(inventoryByCategory(rows)[0].stockCostMinor, 21200)
    assert.equal(inventoryByCategory(rows)[0].productCount, 2)
  })

  it('values Bangladesh inventory without VAT and distinguishes free stock from missing costs', async () => {
    const market = await configure('BD')
    const product = await createProduct({ nameEnglish: 'Free inventory fixture', priceMinor: 1250, priceIncludesVat: false,
      vatCategory: 'exempt', trackStock: true })
    products.push(product.id)
    await adjustStockCount({ id: randomUUID(), productId: product.id, expectedRevision: 0, countedPieces: 3, unitCostMinor: 0, note: 'Free stock' })
    const row = (await getInventorySnapshot(market, product.id)).rows[0]
    assert.deepEqual([row.pieces, row.stockCostMinor, row.sellingValueMinor, row.grossProfitMinor, row.missingCostPieces],
      [3, 0, 3750, 3750, 0])
    const report = await getInventoryReport(inventoryQuery({ q: 'Free inventory fixture' }))
    const html = renderToStaticMarkup(createElement(InventoryReportDocument, {
      report, dictionary: dictionaryForLocale('bn'), locale: 'bn',
    }))
    assert.match(html, /৳১২\.৫০/)
    assert.doesNotMatch(html, /ভ্যাট|VAT/)
  })

  it('values all remaining lots across database pagination', async () => {
    const market = await configure('SA')
    const product = await createProduct({
      nameEnglish: 'Paginated inventory fixture', priceMinor: 200, priceIncludesVat: false,
      vatCategory: 'exempt', trackStock: true,
    })
    products.push(product.id)
    for (let index = 0; index < 103; index++) {
      await adjustStockCount({ id: randomUUID(), productId: product.id, expectedRevision: index,
        countedPieces: index + 1, unitCostMinor: 100, note: 'Count lot fixture' })
    }
    const row = (await getInventorySnapshot(market, product.id)).rows[0]
    assert.deepEqual([row.pieces, row.stockCostMinor, row.sellingValueMinor, row.grossProfitMinor, row.inconsistent],
      [103, 10300, 20600, 10300, false])
  })

  it('can start stock tracking on creation with a ready-to-use piece unit', async () => {
    const created = await createProduct({
      nameEnglish: 'New tracked product', priceMinor: 12_000, priceIncludesVat: false, vatCategory: 'standard', trackStock: true, unitCostMinor: 9_000,
    })
    products.push(created.id)
    const [unit] = stockUnits(created)
    assert.equal(created.trackStock, true)
    assert.equal(created.stockOnHand ?? 0, 0)
    assert.deepEqual([unit.key, unit.buy, unit.sell, unit.priceMinor], ['piece', true, true, 12_000])
    assert.deepEqual(await getRestockPrices([created]), {})

    const priced = await saveStockSettings({
      productId: created.id, trackStock: true,
      units: [{ key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 14_000, fallbackCostMinor: 7_000 }],
    })
    assert.deepEqual([priced.priceMinor, priced.unitCostMinor ?? null], [14_000, null])
    assert.equal(stockUnits(priced)[0].fallbackCostMinor, 7_000)
    const renamed = await updateProduct(created.id, {
      nameEnglish: 'Renamed tracked product', priceMinor: 12_000, unitCostMinor: 0,
      priceIncludesVat: false, vatCategory: 'standard',
    })
    assert.equal(renamed.nameEnglish, 'Renamed tracked product')
    assert.deepEqual([renamed.priceMinor, stockUnits(renamed)[0].fallbackCostMinor], [14_000, 7_000])
  })

  it('suggests only missing pieces for cart restock and full matching units for a staged purchase', async () => {
    await configure('SA')
    const first = await enable((await newProduct('Cart pieces')).id, false, randomUUID())
    const second = await enable((await newProduct('Cart packs')).id)
    const service = await newProduct('Cart service')
    const items = [
      { productId: first.id, stockUnitKey: 'piece', quantityMilliunits: 4000 },
      { productId: first.id, stockUnitKey: 'piece', quantityMilliunits: 6000 },
      { productId: second.id, stockUnitKey: pack, quantityMilliunits: 2000 },
      { productId: second.id, stockUnitKey: 'piece', quantityMilliunits: 1000 },
      { productId: service.id, quantityMilliunits: 1000 },
      { quantityMilliunits: 1000 },
    ]
    const products = [{ ...first, stockOnHand: 6 }, { ...second, stockOnHand: 21 }, service]
    assert.deepEqual(cartStockSuggestions(products, items, 'restock'), [
      { productId: first.id, unitKey: 'piece', quantity: 4 },
      { productId: second.id, unitKey: 'piece', quantity: 0 },
    ])
    assert.deepEqual(cartStockSuggestions(products, items, 'purchase'), [
      { productId: first.id, unitKey: 'piece', quantity: 10 },
      { productId: second.id, unitKey: pack, quantity: 2 },
      { productId: second.id, unitKey: 'piece', quantity: 1 },
    ])
    const packsOnly = { ...second, stockUnits: second.stockUnits?.map((unit) => ({ ...unit, buy: unit.key === pack })) }
    const single = [{ productId: second.id, stockUnitKey: 'piece', quantityMilliunits: 4000 }]
    assert.deepEqual(cartStockSuggestions([packsOnly], single, 'purchase'), [
      { productId: second.id, unitKey: pack, quantity: 1 },
    ])
  })

  it('adds all selected cart stock in one transaction and rolls back a bad row', async () => {
    await configure('BD')
    const first = await enable((await newProduct('Restock pieces')).id, false, randomUUID())
    const second = await enable((await newProduct('Restock packs')).id)
    const rows = [
      { id: randomUUID(), productId: first.id, unitKey: 'piece', quantity: 4, unitCostMinor: 100 },
      { id: randomUUID(), productId: second.id, unitKey: pack, quantity: 2, unitCostMinor: 500 },
    ]
    await assert.rejects(addExistingStockBatch([rows[0], { ...rows[1], unitKey: randomUUID() }]), /available unit/)
    assert.equal((await getStockProduct(first.id))?.stockOnHand, first.stockOnHand)
    await assert.rejects(addExistingStockBatch([rows[0], { ...rows[0], id: randomUUID() }]), /only once/)
    const movements = await addExistingStockBatch(rows)
    assert.deepEqual(movements.map(({ quantityPieces, costMinor }) => [quantityPieces, costMinor]), [[4, 400], [20, 1000]])
    assert.deepEqual((await addExistingStockBatch(rows)).map(({ id }) => id), rows.map(({ id }) => id))
    assert.equal((await getStockProduct(first.id))?.stockOnHand, 4)
    assert.equal((await getStockProduct(second.id))?.stockOnHand, 20)
  })

  it('posts stock independently and deducts the cart only when Checkout finalizes', async () => {
    await configure('SA')
    const product = await enable((await newProduct('Quick restock fixture')).id)
    const supplier = await newPerson('Quick restock supplier')
    const items = [{ productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 2_000, unitPriceMinor: 12_000 }]
    const requestedPieces = stockSalePiecesByProduct(items).get(product.id)!
    assert.equal(suggestedPurchaseQuantity(requestedPieces - (product.stockOnHand ?? 0), 1), 2)
    assert.equal(suggestedPurchaseQuantity(requestedPieces - (product.stockOnHand ?? 0), 10), 1)
    assert.equal(suggestedPurchaseQuantity(-1, 1), 1)

    const purchaseInput = {
      id: randomUUID(), paymentMode: 'later' as const, supplierId: supplier.id,
      items: [{ productId: product.id, unitKey: 'piece', quantity: 3, unitPriceMinor: 3_500 }],
    }
    const purchase = await postStockPurchase(purchaseInput)
    assert.equal((await postStockPurchase(purchaseInput)).id, purchase.id)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 3)
    assert.equal((await getStockPurchase(purchase.id))?.remaining, 10_500)
    const db = await getPayload({ config })
    const { docs: [linked] } = await db.find({ collection: 'money-accounts', depth: 0, where: { stockPurchase: { equals: purchase.id } } })
    const renamed = await updateMoneyRecordDetails(linked.id, { title: 'First delivery', reference: 'Delivery 1', note: '' })
    assert.equal(renamed.title, 'First delivery')
    assert.equal(renamed.stockPurchase, purchase.id)
    assert.equal((await getStockPurchase(purchase.id))?.remaining, 10_500)

    const invoiceInput = { idempotencyKey: randomUUID(), invoiceType: 'simplified' as const, items }
    assert.equal(await findByIdempotencyKey(invoiceInput.idempotencyKey), null)
    const { invoice } = await finalizeInvoiceWithSettlement(invoiceInput, { cashAccount: 'cash' })
    assert.equal(invoice.items[0].cost?.totalCostMinor, 7_000)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 1)
  })

  it('adds existing stock and its inventory cost without recording a purchase, payment, or amount due', async () => {
    const market = await configure('SA')
    const product = await enable((await newProduct('Existing stock fixture')).id)
    const payload = await getPayload({ config })
    const financialCounts = () => Promise.all(
      (['stock-purchases', 'money-accounts', 'money-payments', 'cash-ledger'] as const)
        .map(async (collection) => (await payload.count({ collection })).totalDocs),
    )
    const before = await financialCounts()
    const stock = { id: randomUUID(), productId: product.id, unitKey: pack, quantity: 2, unitCostMinor: 37_550 }
    const movement = await addExistingStock(stock)
    assert.deepEqual([movement.kind, movement.quantityPieces, movement.costMinor], ['count', 20, 75_100])
    assert.equal((await addExistingStock(stock)).id, movement.id)
    await assert.rejects(postStockPurchase({ id: stock.id, paymentMode: 'paid', paymentAccount: 'cash',
      items: [{ productId: product.id, unitKey: pack, quantity: 2, unitPriceMinor: 37_550 }],
    }), /already recorded/)
    assert.deepEqual(await financialCounts(), before)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 20)
    const cash = await getCashReport({ period: 'today' }, market, 1)
    assert.deepEqual(cash.activity.breakdown.stockPurchasesPaid, { cashMinor: 0, bankMinor: 0 })

    const { invoice } = await finalizeInvoiceWithSettlement({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, stockUnitKey: pack, quantityMilliunits: 1000, unitPriceMinor: 95_000 }],
    }, { cashAccount: 'cash' })
    assert.equal(invoice.items[0].cost?.totalCostMinor, 40_000)
    assert.equal(invoice.items[0].cost?.stockCostMinor, 37_550)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 10)
  })

  it('atomically buys and sells with exact totals and uses the new lot before older stock', async () => {
    const market = await configure('SA')
    const product = await enable((await newProduct('Buy for checkout')).id)
    const older = await postStockPurchase({ id: randomUUID(), paymentMode: 'paid', paymentAccount: 'cash', items: [
      { productId: product.id, unitKey: 'piece', quantity: 5, unitPriceMinor: 2_000 },
    ] })
    const items = [{ productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 2_000, unitPriceMinor: 12_000 }]
    const draft = { id: randomUUID(), paymentMode: 'paid' as const, paymentAccount: 'cash' as const,
      items: [{ productId: product.id, unitKey: 'piece', quantity: 3, lineTotalMinor: 11_500, excludedVatMinor: 1_500 }] }
    const stocked = (await getStockProduct(product.id))!
    const cart = items.map((item) => ({ ...item, piecesPerUnit: 1 }))
    const preview = previewCheckoutPurchase([stocked], await getCheckoutStockCosts([stocked]), stockSalePiecesByProduct(cart), draft)
    assert.equal(estimateCartCosts(preview.costs!, cart)[0]?.amountMinor, 6_667)
    assert.equal(preview.products[0].stockOnHand, 8)
    assert.equal(await getStockPurchase(draft.id), null)

    const invoiceInput = { idempotencyKey: randomUUID(), invoiceType: 'simplified' as const, items }
    const before = await getBusinessReport({ period: 'today' })
    const cashBefore = await getCashReport({ period: 'today' }, market, 1)
    const [result, retry] = await Promise.all([
      finalizeCheckoutSale(invoiceInput, { cashAccount: 'cash' }, undefined, draft),
      finalizeCheckoutSale(invoiceInput, { cashAccount: 'cash' }, undefined, draft),
    ])
    assert.equal(retry.invoice.id, result.invoice.id)
    assert.equal(retry.purchase?.id, draft.id)
    assert.equal(result.purchase?.checkoutInvoice, result.invoice.id)
    assert.equal(result.purchase?.items[0].lineTotalMinor, 11_500)
    assert.equal(result.invoice.items[0].cost?.totalCostMinor, 6_667)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 6)
    const { docs: movements } = await getStockHistory({ product: product.id, page: 1 })
    const olderLot = movements.find(({ purchase }) => (typeof purchase === 'string' ? purchase : purchase?.id) === older.id)
    const newLot = movements.find(({ purchase }) => (typeof purchase === 'string' ? purchase : purchase?.id) === draft.id)
    assert.deepEqual([olderLot?.remainingPieces, newLot?.remainingPieces, newLot?.remainingCostMinor], [5, 1, 3_333])

    const after = await getBusinessReport({ period: 'today' })
    assert.equal(after.summary.directCostMinor - before.summary.directCostMinor, 6_667)
    assert.equal(after.summary.operatingProfitMinor - before.summary.operatingProfitMinor, 24_000 - 6_667)
    const cashAfter = await getCashReport({ period: 'today' }, market, 1)
    assert.equal(cashAfter.activity.breakdown.stockPurchasesPaid.cashMinor - cashBefore.activity.breakdown.stockPurchasesPaid.cashMinor, -11_500)
    assert.equal((await getRestockPrices([stocked]))[stockUnitIdentity(product.id, 'piece')], 3_833)
    assert.equal((await getProductBuyingEstimates([stocked]))[product.id].piece.amountMinor, 2_500)
  })

  it('reserves mixed purchase units for the sale ahead of old shortages and rolls back on payment failure', async () => {
    const market = await configure('BD')
    const product = await enable((await newProduct('Stock below zero')).id)
    const supplier = await newPerson('Checkout supplier')
    const customer = await newPerson('Checkout customer')
    const older = await finalizeInvoice({ idempotencyKey: randomUUID(), invoiceType: 'sales', items: [
      { productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 5_000, unitPriceMinor: 12_000 },
    ] }, { cashAccount: 'cash' })
    assert.equal((await getStockProduct(product.id))?.stockOnHand, -5)
    const draft = { id: randomUUID(), paymentMode: 'partial' as const, paymentAccount: 'bank' as const, paidMinor: 20_000,
      supplierId: supplier.id, bankName: 'Bank', transactionReference: 'STOCK-SALE-BD', items: [
        { productId: product.id, unitKey: 'piece', quantity: 3, lineTotalMinor: 9_000 },
        { productId: product.id, unitKey: pack, quantity: 1, lineTotalMinor: 40_000 },
      ] }
    const input = { idempotencyKey: randomUUID(), invoiceType: 'sales' as const, items: [
      { productId: product.id, stockUnitKey: pack, quantityMilliunits: 1_000, unitPriceMinor: 95_000 },
      { productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 2_000, unitPriceMinor: 12_000 },
    ] }
    const settlement = { personId: customer.id, accountIdempotencyKey: randomUUID() }
    await assert.rejects(finalizeCheckoutSale(input, {}, { ...settlement, initialPayment: {
      amountMinor: 120_000, paymentMethod: 'cash', idempotencyKey: randomUUID(),
    } }, draft), /less than/)
    assert.equal(await getStockPurchase(draft.id), null)
    assert.equal(await findByIdempotencyKey(input.idempotencyKey), null)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, -5)

    const before = await getCashReport({ period: 'today' }, market, 1)
    const paid = await finalizeCheckoutSale(input, {}, settlement, draft)
    assert.deepEqual(paid.invoice.items.map((item) => item.cost?.totalCostMinor), [37_000, 8_000])
    assert.equal((await getStockProduct(product.id))?.stockOnHand, -4)
    assert.equal((await findByIdempotencyKey(older.idempotencyKey))?.items[0].cost?.totalCostMinor, older.items[0].cost?.totalCostMinor)
    assert.equal(paid.account?.originalAmountMinor, 119_000)
    assert.equal((await getStockPurchase(draft.id))?.remaining, 29_000)
    const after = await getCashReport({ period: 'today' }, market, 1)
    assert.equal(after.activity.breakdown.stockPurchasesPaid.bankMinor - before.activity.breakdown.stockPurchasesPaid.bankMinor, -20_000)
    assert.equal(after.activity.breakdown.salesReceived.bankMinor - before.activity.breakdown.salesReceived.bankMinor, 0)

    const deferred = { ...draft, id: randomUUID(), paymentMode: 'later' as const, paidMinor: undefined, paymentAccount: undefined,
      items: [{ productId: product.id, unitKey: 'piece', quantity: 6, lineTotalMinor: 10_004 }] }
    const onePiece = { ...input.items[1], quantityMilliunits: 1_000, piecesPerUnit: 1 }
    const negative = (await getStockProduct(product.id))!
    const deferredPreview = previewCheckoutPurchase([negative], await getCheckoutStockCosts([negative]), stockSalePiecesByProduct([onePiece]), deferred)
    assert.equal(estimateCartCosts(deferredPreview.costs!, [onePiece])[0]?.amountMinor, 1_667)
    const deferredSale = await finalizeCheckoutSale({ ...input, idempotencyKey: randomUUID(), items: [onePiece] },
      { cashAccount: 'cash' }, undefined, deferred)
    assert.equal(deferredSale.invoice.items[0].cost?.totalCostMinor, 1_667)
    assert.equal((await getStockPurchase(deferred.id))?.remaining, 10_004)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 1)
    const { docs: history } = await getStockHistory({ product: product.id, page: 1 })
    assert.equal(history.reduce((pieces, row) => pieces + row.remainingPieces, 0), 1)
    const afterDeferred = await getCashReport({ period: 'today' }, market, 1)
    assert.deepEqual(afterDeferred.activity.breakdown.stockPurchasesPaid, after.activity.breakdown.stockPurchasesPaid)
    const first = (await getStockPurchase(draft.id))!.account!
    const second = (await getStockPurchase(deferred.id))!.account!
    const date = todayDateInput(market)
    const addition = await addMoneyAmount({
      accountId: second.id, description: 'Extra items', entryDate: date, amountMinor: 500, idempotencyKey: randomUUID(),
    })
    assert.equal(moneyRelationId(addition.account), second.id)
    assert.equal((await getStockPurchase(deferred.id))?.remaining, 10_004)
    const splitInput = {
      direction: 'weOwe' as const, personId: supplier.id, paymentDate: date, paymentMethod: 'cash' as const,
      amountMinor: 6_000, idempotencyKey: randomUUID(),
      allocations: [{ accountId: first.id, amountMinor: 4_000 }, { accountId: second.id, amountMinor: 2_000 }],
    }
    await assert.rejects(createSplitPayment({ ...splitInput, personId: customer.id }), /same person/)
    const split = await createSplitPayment(splitInput)
    assert.equal((await getStockPurchase(draft.id))?.remaining, 25_000)
    assert.equal((await getStockPurchase(deferred.id))?.remaining, 8_004)
    const afterSplit = await getCashReport({ period: 'today' }, market, 1)
    assert.equal(afterSplit.activity.breakdown.stockPurchasesPaid.cashMinor -
      afterDeferred.activity.breakdown.stockPurchasesPaid.cashMinor, -6_000)
    await voidMoneyPayment(split[0].id, 'Wrong delivery')
    assert.equal((await getStockPurchase(deferred.id))?.remaining, 10_004)
    assert.deepEqual((await getCashReport({ period: 'today' }, market, 1)).activity.breakdown.stockPurchasesPaid,
      afterDeferred.activity.breakdown.stockPurchasesPaid)
    const payment = await createMoneyPayment({
      accountId: second.id, paymentDate: date, amountMinor: 10_504, paymentMethod: 'cash', idempotencyKey: randomUUID(),
    })
    const purchase = (await getStockPurchase(deferred.id))!
    assert.deepEqual([purchase.paid, purchase.remaining], [10_004, 0])
    const daily = (await getDailyStockPayments(market, date)).find(({ id }) => id === 'payment:' + payment.id)
    assert.equal(daily?.amountMinor, 10_004)
    const cash = (await getCashReport({ period: 'today' }, market, 1)).activity.breakdown
    assert.equal(cash.stockPurchasesPaid.cashMinor - afterDeferred.activity.breakdown.stockPurchasesPaid.cashMinor, -10_004)
    assert.equal(cash.moneyPaidToPeople.cashMinor - afterDeferred.activity.breakdown.moneyPaidToPeople.cashMinor, -500)
  })

  it('shares fixed packs across products with separate prices and barcodes and keeps archived units usable', async () => {
    await configure('SA')
    const input = {
      nameEnglish: 'Checkout dozen fixture', priceMinor: 2400, priceIncludesVat: false,
      vatCategory: 'zero' as const, trackStock: true,
    }
    await assert.rejects(createStockUnitDefinition({ name: 'Pack', pieces: 1.5 }))
    const definition = await createStockUnitDefinition({ name: ' Pack ', pieces: 12 })
    const large = await createStockUnitDefinition({ name: 'Pack', pieces: 13 })
    await assert.rejects(createStockUnitDefinition({ name: 'pack', pieces: 12 }), /already exists/)
    const product = await createProduct({ ...input, initialStockUnitId: definition.id })
    products.push(product.id)
    const other = await createProduct({ ...input, nameEnglish: 'Another pack product', priceMinor: 3000, initialStockUnitId: definition.id })
    products.push(other.id)
    const [unit] = stockUnits(product)
    const [otherUnit] = stockUnits(other)
    assert.notEqual(unit.key, 'piece')
    assert.notEqual(unit.key, otherUnit.key)
    assert.notEqual(unit.code, otherUnit.code)
    assert.equal(otherUnit.priceMinor, 3000)
    assert.deepEqual([unit.definition, unit.name, unit.pieces, unit.priceMinor, unit.buy, unit.sell], [definition.id, 'Pack', 12, 2400, true, true])
    const row = { key: unit.key, definitionId: definition.id, buy: true, sell: true, priceMinor: 2400 }
    const update = (units: (typeof row)[]) => saveStockSettings({ productId: product.id, trackStock: true, units })
    await assert.rejects(update([{ ...row, definitionId: large.id }]), /different unit/)
    await assert.rejects(update([row, { ...row, key: randomUUID() }]), /already uses/)
    await setStockUnitDefinitionArchived(definition.id, true)
    assert(!(await getStockUnitDefinitions()).some(({ id }) => id === definition.id))
    await assert.rejects(createProduct({ ...input, initialStockUnitId: definition.id }), /active unit/)
    await update([row])
    const invoice = await finalizeInvoice({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, stockUnitKey: unit.key, quantityMilliunits: 2000, unitPriceMinor: unit.priceMinor }],
    })
    assert.equal(invoice.totalMinor, 4800)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, -24)
  })

  it('costs each configured unit independently and preserves recorded history after deleting a unit', async () => {
    await configure('SA')
    const product = await newProduct('Unit fallback price fixture')
    const box = await createStockUnitDefinition({ name: 'Box of ten', pieces: 10 })
    const piece = { key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 300, fallbackCostMinor: 170 }
    const boxed = { key: pack, definitionId: box.id, buy: true, sell: true, priceMinor: 2_800, fallbackCostMinor: 1_001 }
    const settings = { productId: product.id, trackStock: true, units: [piece, boxed] }
    const configured = await saveStockSettings(settings)
    await assert.rejects(saveStockSettings({ ...settings, trackStock: false }), /cannot be turned off/)
    await assert.rejects(saveStockSettings({ ...settings, units: [{ ...piece, sell: false }] }), /at least one/)

    const revision = configured.stockRevision ?? 0
    await adjustStockCount({ id: randomUUID(), productId: product.id, countedPieces: 3, expectedRevision: revision, note: 'Opening pieces' })
    const stocked = (await getStockProduct(product.id))!
    const line = { productId: product.id, stockUnitKey: pack, quantityMilliunits: 1_000, unitPriceMinor: 2_800 }
    const preview = estimateCartCosts(await getCheckoutStockCosts([stocked]), [{ ...line, piecesPerUnit: 10 }])
    assert.equal(preview[0]?.amountMinor, 1_001)
    assert.deepEqual((await getProductBuyingEstimates([stocked]))[product.id][pack], { amountMinor: 1_001, source: 'configured' })
    const invoice = await finalizeInvoice({
      idempotencyKey: randomUUID(), invoiceType: 'simplified', items: [line],
    }, { cashAccount: 'cash' })
    assert.equal(invoice.items[0].cost?.totalCostMinor, 1_001)
    assert.equal(invoice.items[0].cost?.stockCostMinor, 1_211)

    await postStockPurchase({
      id: randomUUID(), paymentMode: 'paid', paymentAccount: 'cash',
      items: [{ productId: product.id, unitKey: pack, quantity: 1, unitPriceMinor: 1_250 }],
    })
    const updated = await saveStockSettings({ ...settings, units: [piece] })
    assert.deepEqual(stockUnits(updated).map(({ key }) => key), ['piece'])
    assert.equal(updated.stockOnHand, 3)
    assert.equal((await getProductBuyingHistory(updated)).units.find(({ key }) => key === pack)?.observed?.averageMinor, 1_250)
    assert.equal((await getProductSellingHistory(updated)).units.find(({ key }) => key === pack)?.quantityMilliunits, 1_000)
    await assert.rejects(finalizeInvoice({
      idempotencyKey: randomUUID(), invoiceType: 'simplified', items: [line],
    }, { cashAccount: 'cash' }), /available unit/)
  })

  it('applies a later fallback price to unsold unpriced count stock and uses that cost when selling', async () => {
    await configure('SA')
    const product = await newProduct('Unpriced opening stock')
    const definition = await getPackDefinition()
    const settings = {
      productId: product.id, trackStock: true, units: [
        { key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 500 },
        { key: pack, definitionId: definition.id, buy: true, sell: true, priceMinor: 4_500 },
      ],
    }
    await saveStockSettings(settings)
    const count = await adjustStockCount({
      id: randomUUID(), productId: product.id, countedPieces: 200, expectedRevision: 0, note: 'Opening count',
    })
    assert.equal(count.costMinor, 0)
    assert.equal(count.estimatedPieces, 200)
    const sell = (quantity: number) => finalizeInvoice({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, stockUnitKey: 'piece', quantityMilliunits: quantity * 1000, unitPriceMinor: 500 }],
    }, { cashAccount: 'cash' })
    const earlier = await sell(20)
    const configured = await saveStockSettings({
      ...settings, units: [settings.units[0], { ...settings.units[1], fallbackCostMinor: 2500 }],
    })
    const payload = await getPayload({ config })
    const lot = () => payload.findByID({ collection: 'stock-movements', id: count.id, depth: 0 })
    assert.deepEqual([(await lot()).remainingPieces, (await lot()).costMinor, (await lot()).remainingCostMinor], [180, 45_000, 45_000])
    assert.equal(configured.stockOnHand, 180)
    const earlierCost = (await payload.findByID({ collection: 'invoices', id: earlier.id, depth: 0 })).items[0].cost
    assert.equal(earlierCost?.source, 'missing')
    assert.equal(earlierCost?.totalCostMinor ?? null, null)
    assert.equal(estimateStockCost((await getCheckoutStockCosts([configured]))[product.id], 2)?.amountMinor, 500)
    const later = await sell(2)
    assert.equal(later.items[0].cost?.totalCostMinor, 500)
    await saveStockSettings({
      ...settings, units: [settings.units[0], { ...settings.units[1], fallbackCostMinor: 3000 }],
    })
    assert.deepEqual([(await lot()).costMinor, (await lot()).remainingCostMinor], [45_000, 44_500])
  })

  it('repairs older zero-cost count stock only when selected and preserves explicitly free stock', async () => {
    await configure('SA')
    const product = await newProduct('Older opening stock')
    const settings = {
      productId: product.id, trackStock: true, units: [
        { key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 500 },
      ],
    }
    await saveStockSettings(settings)
    const count = await adjustStockCount({
      id: randomUUID(), productId: product.id, countedPieces: 10, expectedRevision: 0, note: 'Legacy count',
    })
    const free = await adjustStockCount({
      id: randomUUID(), productId: product.id, countedPieces: 15, expectedRevision: 1, note: 'Free stock', unitCostMinor: 0,
    })
    const payload = await getPayload({ config })
    await payload.update({ collection: 'stock-movements', id: count.id, data: { estimatedPieces: null, countCostSource: null, countCostUnitKey: null } })
    assert.equal((await getMissingCountCosts(1, product.id)).totalDocs, 1)
    const priced = { ...settings, units: [{ ...settings.units[0], fallbackCostMinor: 100 }] }
    await saveStockSettings(priced)
    const lot = (id: string) => payload.findByID({ collection: 'stock-movements', id, depth: 0 })
    assert.equal((await lot(count.id)).costMinor, 0)
    const [proposal] = (await getMissingCountCosts(1, product.id)).rows
    assert.equal(proposal.price?.amountMinor, 100)
    await correctCountCosts([{ id: randomUUID(), productId: product.id, movementId: count.id,
      expectedRemainingPieces: 10, expectedRemainingCostMinor: 0, expectedNewCostMinor: 1000 }], true)
    assert.equal((await lot(count.id)).remainingCostMinor, 1000)
    assert.equal((await lot(free.id)).costMinor, 0)
    assert.equal((await getMissingCountCosts(1, product.id)).totalDocs, 0)
  })

  it('displays per-piece buying costs with extra decimal precision in both markets', () => {
    const sa = MARKET_PROFILES.SA
    const bd = MARKET_PROFILES.BD
    assert.equal(formatCountCostPerPiece(5000, 10, sa), formatCountCostPerPiece(500, 1, sa))
    assert.match(formatCountCostPerPiece(7750, 12, sa), /^≈ .*6\.4583/)
    assert.match(formatCountCostPerPiece(7750, 12, bd), /^≈ ৳6\.4583/)
    assert.match(formatCountCostPerPiece(1, 2, sa), /0\.005\b/)
    assert.match(formatCountCostPerPiece(0, 10, bd), /৳0\.00/)
  })

  it('preserves six-decimal unit buying rates while rounding only posted totals', async () => {
    const market = await configure('SA')
    const product = await newProduct('Precise stock rate fixture')
    const base = { key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 12000 }
    const settings = { productId: product.id, trackStock: true, units: [base] }
    await saveStockSettings(settings)
    const count = await adjustStockCount({
      id: randomUUID(), productId: product.id, countedPieces: 120, expectedRevision: 0, note: 'Opening',
    })
    const rate = parseStockCostRate('4.166667', market)!
    assert.equal(rate, 4166667)
    assert.equal(parseStockCostRate('4.1666671', market), null)
    const priced = await saveStockSettings({ ...settings, units: [{ ...base, fallbackCostSubminor: rate }] })
    const unit = stockUnits(priced)[0]
    assert.equal(unit.fallbackCostMinor, 417)
    assert.equal(unit.fallbackCostSubminor, rate)
    assert.equal(stockRateDecimal(unit.fallbackCostMinor!, unit.fallbackCostSubminor, market), '4.166667')
    const estimate = (await getProductBuyingEstimates([priced]))[product.id].piece
    assert.deepEqual(estimate, { amountMinor: 417, amountSubminor: rate, source: 'configured' })
    assert.match(formatStockRate(estimate.amountMinor, estimate.amountSubminor, market), /4\.166667/)
    assert.equal((await getInventorySnapshot(market, product.id)).rows[0].stockCostMinor, 50000)
    const customRate = parseStockCostRate('6.123456', market)!
    const custom = await saveStockSettings({ ...settings, units: [{ ...base, fallbackCostSubminor: customRate, useFallbackCost: true }] })
    assert.equal((await getProductBuyingEstimates([custom]))[product.id].piece.amountSubminor, customRate)
    const added = await addExistingStock({ id: randomUUID(), productId: product.id, unitKey: 'piece', quantity: 3 })
    assert.equal(added.costMinor, 1837)
    const newRate = parseStockCostRate('4.333333', market)!
    const [correction] = await correctCountCosts([{
      id: randomUUID(), productId: product.id, movementId: count.id, expectedRemainingPieces: 120,
      expectedRemainingCostMinor: 50000, expectedNewCostMinor: 52000, unitKey: 'piece', manualSubminor: newRate,
    }])
    assert.equal(correction.unitCostSubminor, newRate)
    assert.equal((await getInventorySnapshot(market, product.id)).rows[0].stockCostMinor, 53837)
    const stocked = (await getStockProduct(product.id))!
    const item = { productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 135000, unitPriceMinor: 12000 }
    const cost = estimateCartCosts(await getCheckoutStockCosts([stocked]), [{ ...item, piecesPerUnit: 1 }])[0]
    assert.equal(cost?.amountMinor, 82667)
    const sale = await finalizeInvoice({ idempotencyKey: randomUUID(), invoiceType: 'simplified', items: [item] },
      { cashAccount: 'cash' })
    assert.equal(sale.items[0].cost?.totalCostMinor, 82667)
    assert.equal(sale.items[0].cost?.stockCostMinor, 61185)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, -12)
    // Replacing older two-decimal settings clears the high-precision override safely.
    const reset = await saveStockSettings({ ...settings, units: [{ ...base, fallbackCostMinor: 500,
      useFallbackCost: false }] })
    assert.equal(stockUnits(reset)[0].fallbackCostSubminor ?? null, null)
    assert.deepEqual((await getProductBuyingEstimates([reset]))[product.id].piece, { amountMinor: 500, source: 'configured' })
  })

  it('supports precise fallback costs for Bangladesh historical sales and manual stock additions', async () => {
    const market = await configure('BD')
    const product = await newProduct('BD precise rate fixture')
    const base = { key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 12000 }
    const rate = parseStockCostRate('0.333333', market)!
    const current = await saveStockSettings({ productId: product.id, trackStock: true,
      units: [{ ...base, fallbackCostSubminor: rate }] })
    const item = { productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 3000, unitPriceMinor: 12000 }
    assert.deepEqual(estimateCartCosts(await getCheckoutStockCosts([current]), [{ ...item, piecesPerUnit: 1 }], false),
      [{ amountMinor: 100, source: 'configured' }])
    assert.equal(formatStockRate(33, rate, market), '৳0.333333')
    const count = await adjustStockCount({ id: randomUUID(), productId: product.id, countedPieces: 3,
      expectedRevision: 0, note: 'Manual', unitCostSubminor: rate })
    assert.equal(count.costMinor, 100)
    const added = await addExistingStock({ id: randomUUID(), productId: product.id, quantity: 3, unitKey: 'piece', unitCostSubminor: 166667 })
    assert.equal(added.costMinor, 50)
    assert.equal((await getInventorySnapshot(market, product.id)).rows[0].stockCostMinor, 150)
  })

  it('values count adjustments by unit and preferred price, then corrects only remaining cost', async () => {
    const market = await configure('SA')
    const product = await newProduct('Correct count value')
    const definition = await getPackDefinition()
    const unit = { key: pack, definitionId: definition.id, buy: true, sell: true, priceMinor: 12000, fallbackCostMinor: 10000 }
    const settings = { productId: product.id, trackStock: true, units: [unit] }
    await saveStockSettings(settings)
    const count = await adjustStockCount({ id: randomUUID(), productId: product.id, countedPieces: 360, expectedRevision: 0, note: 'Opening' })
    assert.equal(count.costMinor, 360000)
    const sale = await finalizeInvoice({ idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, stockUnitKey: pack, quantityMilliunits: 1000, unitPriceMinor: 12000 }],
    }, { cashAccount: 'cash' })
    assert.equal(sale.items[0].cost?.totalCostMinor, 10000)
    const updated = await saveStockSettings({ ...settings, units: [{ ...unit, fallbackCostMinor: 5000 }] })
    const payload = await getPayload({ config })
    const lot = () => payload.findByID({ collection: 'stock-movements', id: count.id, depth: 0 })
    assert.equal((await lot()).remainingCostMinor, 350000)
    const input = { id: randomUUID(), productId: product.id, movementId: count.id,
      expectedRemainingPieces: 350, expectedRemainingCostMinor: 350000, expectedNewCostMinor: 175000, unitKey: pack }
    await assert.rejects(correctCountCosts([{ ...input, expectedNewCostMinor: 1 }]), /price changed/)
    const [correction] = await correctCountCosts([input])
    assert.equal((await correctCountCosts([input]))[0].id, correction.id)
    assert.deepEqual([(await lot()).costMinor, (await lot()).remainingCostMinor], [185000, 175000])
    assert.equal((await getStockProduct(product.id))?.stockRevision, updated.stockRevision)
    assert.equal((await payload.findByID({ collection: 'invoices', id: sale.id })).items[0].cost?.totalCostMinor, 10000)
    assert.equal((await getInventorySnapshot(market, product.id)).rows[0].stockCostMinor, 175000)
    const purchased = await postStockPurchase({ id: randomUUID(), paymentMode: 'paid', paymentAccount: 'cash',
      items: [{ productId: product.id, unitKey: pack, quantity: 1, unitPriceMinor: 4600, excludedVatMinor: 600 }] })
    assert.equal(purchased.totalMinor, 4600)
    const fromHistory = await addExistingStock({ id: randomUUID(), productId: product.id, unitKey: pack, quantity: 1 })
    assert.equal(fromHistory.costMinor, 4000)
    assert.equal(fromHistory.countCostSource, 'sameUnit')
    await saveStockSettings({ ...settings, units: [{ ...unit, fallbackCostMinor: 5500, useFallbackCost: true }] })
    const custom = await addExistingStock({ id: randomUUID(), productId: product.id, unitKey: pack, quantity: 2 })
    assert.equal(custom.costMinor, 11000)
    assert.equal(custom.countCostSource, 'fallback')
    const manual = await adjustStockCount({ id: randomUUID(), productId: product.id, countedPieces: 400,
      expectedRevision: (await getStockProduct(product.id))!.stockRevision!, note: 'Manual', unitCostMinor: 3000, costUnitKey: pack })
    assert.equal(manual.costMinor, 3000)
    assert.equal((await lot()).remainingCostMinor, 175000)
  })

  it('automatically values previously unpriced stock from a new purchase in Bangladesh', async () => {
    const market = await configure('BD')
    const product = await newProduct('Purchase fills missing count')
    const definition = await getPackDefinition()
    const settings = { productId: product.id, trackStock: true, units: [
      { key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 500 },
      { key: pack, definitionId: definition.id, buy: true, sell: true, priceMinor: 4500 },
    ] }
    await saveStockSettings(settings)
    const count = await addExistingStock({ id: randomUUID(), productId: product.id, unitKey: pack, quantity: 2 })
    assert.equal(count.countCostSource, 'unpriced')
    await postStockPurchase({ id: randomUUID(), paymentMode: 'paid', paymentAccount: 'cash',
      items: [{ productId: product.id, unitKey: 'piece', quantity: 5, unitPriceMinor: 120 }] })
    const payload = await getPayload({ config })
    const repaired = await payload.findByID({ collection: 'stock-movements', id: count.id })
    assert.equal(repaired.remainingCostMinor, 2400)
    assert.equal(repaired.countCostSource, 'allPurchases')
    const stats = (await getInventorySnapshot(market, product.id)).rows[0]
    assert.deepEqual([stats.missingCostPieces, stats.stockCostMinor], [0, 3000])
  })

  it('permanently purges only safe hidden count groups and blocks duplicate requests', async () => {
    const market = await configure('SA')
    const product = await enable((await newProduct('Purge count fixture')).id)
    const first = { id: randomUUID(), productId: product.id, expectedRevision: 0, countedPieces: 5, note: 'Initial count' }
    const initial = await adjustStockCount(first)
    const remove = await adjustStockCount({ ...first, id: randomUUID(), expectedRevision: 1, countedPieces: 0 })
    const remaining = await adjustStockCount({ ...first, id: randomUUID(), expectedRevision: 2, countedPieces: 3 })
    await changeCountHistory({ productId: product.id, deleted: true })
    const candidates = await getCountPurgeCandidates(product.id)
    assert.deepEqual(new Set(candidates.ids), new Set([initial.id, remove.id]))
    assert.deepEqual(candidates.individual, [remove.id])
    await assert.rejects(purgeCountHistory({ productId: product.id, movementId: initial.id }), /referenced/)
    const before = (await getInventorySnapshot(market, product.id)).rows[0]
    assert.equal(await purgeCountHistory({ productId: product.id }), 2)
    const payload = await getPayload({ config })
    assert.equal(await payload.findByID({ collection: 'stock-movements', id: initial.id, disableErrors: true }), null)
    assert.equal(await payload.findByID({ collection: 'stock-movements', id: remove.id, disableErrors: true }), null)
    assert.equal((await getStockHistory({ product: product.id, page: 1, deletedCounts: true })).docs[0].id, remaining.id)
    assert.equal(await purgeCountHistory({ productId: product.id }), 0)
    assert.equal((await getStockProduct(product.id))?.stockRevision, 3)
    const after = (await getInventorySnapshot(market, product.id)).rows[0]
    assert.equal(after.stockCostMinor, before.stockCostMinor)
    assert.equal(after.onHand, before.onHand)
    await assert.rejects(adjustStockCount(first), /permanently removed/)
    await assert.rejects(postStockPurchase({ id: initial.id, paymentMode: 'paid', paymentAccount: 'cash',
      items: [{ productId: product.id, unitKey: 'piece', quantity: 1, unitPriceMinor: 4000 }] }), /permanently removed/)
    const sale = await finalizeInvoice({ idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 3000, unitPriceMinor: 12000 }],
    }, { cashAccount: 'cash' })
    assert.equal(sale.items[0].cost?.totalCostMinor, 12000)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 0)
    assert.equal((await payload.findByID({ collection: 'stock-movements', id: remaining.id })).remainingPieces, 0)
    await changeCountHistory({ productId: product.id, deleted: true })
    assert.equal(await purgeCountHistory({ productId: product.id }), 0)
  })

  it('deletes and restores count history across pages without changing stock, FIFO costs or financial records', async () => {
    const market = await configure('SA')
    const product = await enable((await newProduct('Count history fixture')).id)
    const productId = product.id
    const countIds: string[] = []
    for (let index = 0; index < 21; index++) {
      const count = await adjustStockCount({
        id: randomUUID(), productId, expectedRevision: index, countedPieces: index + 3, note: 'Count fixture',
      })
      countIds.push(count.id)
    }
    await postStockPurchase({
      id: randomUUID(), paymentMode: 'paid', paymentAccount: 'cash',
      items: [{ productId, unitKey: 'piece', quantity: 1, unitPriceMinor: 5000 }],
    })
    const sell = () => finalizeInvoice({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId, stockUnitKey: 'piece', quantityMilliunits: 1000, unitPriceMinor: 12000 }],
    }, { cashAccount: 'cash' })
    const invoice = await sell()
    const payload = await getPayload({ config })
    const stocked = (await getStockProduct(productId))!
    const costs = await getCheckoutStockCosts([stocked])
    const beforeReport = (await getBusinessReport({ period: 'today' })).summary
    const beforeCash = (await getCashReport({ period: 'today' }, market, 1)).activity
    const history = () => getStockHistory({ product: productId, page: 1 })
    const allMovements = async () => {
      const { docs } = await payload.find({
        collection: 'stock-movements', depth: 0, pagination: false, sort: 'sequence',
        where: { product: { equals: productId } },
        select: { id: true, quantityPieces: true, balancePieces: true, costMinor: true,
          remainingPieces: true, remainingCostMinor: true, allocations: true },
      })
      return docs
    }
    const ledger = await allMovements()
    assert.equal((await history()).totalDocs, 23)
    assert.equal(await getVisibleStockCountTotal(productId), 21)
    const sale = (await history()).docs.find(({ kind }) => kind === 'sale')!
    await assert.rejects(changeCountHistory({ productId, movementId: sale.id, deleted: true }), /count adjustment/)

    const first = countIds[0]
    assert.equal(await changeCountHistory({ productId, movementId: first, deleted: true }), 1)
    assert.equal(await changeCountHistory({ productId, movementId: first, deleted: true }), 0)
    assert.equal((await history()).totalDocs, 22)
    assert.deepEqual((await getStockHistory({ product: productId, page: 1, deletedCounts: true })).docs.map(({ id }) => id), [first])
    assert.equal(await changeCountHistory({ productId, movementId: first, deleted: false }), 1)
    assert.equal((await history()).totalDocs, 23)

    assert.equal(await changeCountHistory({ productId, deleted: true }), 21)
    assert.equal(await changeCountHistory({ productId, deleted: true }), 0)
    assert.equal(await getVisibleStockCountTotal(productId), 0)
    assert.deepEqual((await history()).docs.map(({ kind }) => kind).sort(), ['purchase', 'sale'])
    const deleted = (page: number) => getStockHistory({ product: productId, page, deletedCounts: true })
    assert.equal((await deleted(1)).totalDocs, 21)
    assert.equal((await deleted(1)).docs.length, 20)
    assert.equal((await deleted(2)).docs.length, 1)

    const after = (await getStockProduct(productId))!
    assert.equal(after.stockOnHand, stocked.stockOnHand)
    assert.equal(after.stockRevision, stocked.stockRevision)
    assert.deepEqual(await allMovements(), ledger)
    assert.deepEqual(await getCheckoutStockCosts([after]), costs)
    assert.deepEqual((await getBusinessReport({ period: 'today' })).summary, beforeReport)
    assert.deepEqual((await getCashReport({ period: 'today' }, market, 1)).activity, beforeCash)
    const original = (await payload.findByID({ collection: 'invoices', id: invoice.id, depth: 0 })).items[0].cost
    assert.equal(original?.totalCostMinor, 5000)
    assert.equal(original?.stockCostMinor, 4000)
    const laterSale = await sell()
    assert.equal(laterSale.items[0].cost?.totalCostMinor, 5000)
    assert.equal(laterSale.items[0].cost?.stockCostMinor, 4000)
    assert.equal(await changeCountHistory({ productId, movementId: first, deleted: false }), 1)
    assert.equal((await deleted(1)).totalDocs, 20)
    assert.equal(await getVisibleStockCountTotal(productId), 1)
  })

  it('preserves SKUs and identifies the correct buying or selling pack without collisions', async () => {
    const created = await newProduct('Stock label fixture')
    const originalCode = stockUnits(created)[0].code
    const product = await enable(created.id, true)
    assert.equal(product.sku, created.sku)
    assert.equal(product.priceMinor, 95_000)
    assert.equal(findScan([product], originalCode, 'buy')?.unit.key, 'piece')
    assert.equal(findScan([product], originalCode, 'sell'), undefined)
    assert.equal(findScan([product], '248010', 'sell')?.unit.pieces, 10)
    assert.equal(findScan([product], stockUnits(product)[1].code, 'sell')?.product.id, product.id)
    const other = await newProduct('Stock duplicate fixture')
    await assert.rejects(enable(other.id), /already assigned/)

    const updated = await saveStockSettings({ productId: product.id, trackStock: true, units: [
      { key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 13_000, externalCode: '248001' },
      { key: pack, definitionId: (await getPackDefinition()).id, buy: true, sell: true, priceMinor: 97_000, externalCode: '248010' },
    ] })
    assert.equal(updated.priceMinor, 13_000)
    assert.deepEqual(stockUnits(updated).filter(({ sell }) => sell).map(({ priceMinor }) => priceMinor), [13_000, 97_000])
  })

  it('records BD purchases and payments once and uses weighted buying costs and retains FIFO stock across live, board, and paper sales', async () => {
    const market = await configure('BD')
    const today = todayDateInput(market)
    const product = await enable((await newProduct('BD shampoo stock fixture')).id)
    const supplier = await newPerson('Nadia stock vendor')
    const customer = await newPerson('Karim stock customer')
    const packKey = stockUnitIdentity(product.id, pack)
    const pieceKey = stockUnitIdentity(product.id, 'piece')
    assert.deepEqual((await getProductBuyingEstimates([product]))[product.id], {
      piece: { amountMinor: 4_000, source: 'configured' },
      [pack]: { amountMinor: 40_000, source: 'configured' },
    })
    assert.deepEqual(await getRestockPrices([product]), { [pieceKey]: 4_000, [packKey]: 40_000 })
    const before = await getCashReport({ period: 'today' }, market, 1)
    const first = { id: randomUUID(), paymentMode: 'paid' as const, paymentAccount: 'cash' as const,
      items: [{ productId: product.id, unitKey: pack, quantity: 1, unitPriceMinor: 50_000 }] }
    const purchase = await postStockPurchase(first)
    assert.equal((await postStockPurchase(first)).id, purchase.id)
    assert.equal(purchase.currencyCode, 'BDT')
    assert.deepEqual(await getRestockPrices([product]), { [pieceKey]: 5_000, [packKey]: 50_000 })
    assert.deepEqual((await getProductBuyingEstimates([product]))[product.id].piece, { amountMinor: 5_000, source: 'allPurchases' })
    const second = await postStockPurchase({
      id: randomUUID(), paymentMode: 'partial', paymentAccount: 'bank', paidMinor: 20_000, supplierId: supplier.id,
      bankName: 'Bank', transactionReference: 'STOCK-BD', reference: 'SUPPLIER-41',
      items: [{ productId: product.id, unitKey: 'piece', quantity: 10, unitPriceMinor: 7_000 }],
    })
    const payable = await getStockPurchase(second.id)
    assert.equal(payable?.remaining, 50_000)
    assert.deepEqual(await getRestockPrices([product]), { [pieceKey]: 7_000, [packKey]: 70_000 })
    const balances = await getStockPurchaseBalances([purchase, second])
    assert.deepEqual(balances.map(({ paid, remaining }) => [paid, remaining]), [[50_000, 0], [20_000, 50_000]])
    assert((await getStockPurchases({ page: 1, search: product.nameEnglish })).docs.some(({ id }) => id === second.id))
    assert.equal((await getStockPurchases({ page: 1, person: supplier.id })).totalDocs, 1)
    const stockPayment = await createMoneyPayment({
      accountId: payable!.account!.id, amountMinor: 50_000, idempotencyKey: randomUUID(), paymentDate: today, paymentMethod: 'cash',
    })
    assert.equal((await getStockPurchase(second.id))?.remaining, 0)
    assert(!(await getExpenseCashLinks(market)).some(({ id }) => id === stockPayment.id))
    const cash = await getCashReport({ period: 'today' }, market, 1)
    assert.equal(cash.activity.breakdown.stockPurchasesPaid.cashMinor - before.activity.breakdown.stockPurchasesPaid.cashMinor, -100_000)
    assert.equal(cash.activity.breakdown.stockPurchasesPaid.bankMinor - before.activity.breakdown.stockPurchasesPaid.bankMinor, -20_000)
    await voidMoneyPayment(stockPayment.id, 'Test reversed payout')
    assert.equal((await getStockPurchase(second.id))?.remaining, 50_000)
    assert.equal((await getStockPurchaseBalances([second]))[0].paid, 20_000)

    const items = [
      { productId: product.id, stockUnitKey: pack, quantityMilliunits: 1_000, unitPriceMinor: 95_000 },
      { productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 2_000, unitPriceMinor: 12_000 },
    ]
    const input = { idempotencyKey: randomUUID(), invoiceType: 'sales' as const, items, customerPersonId: customer.id }
    const stockedProduct = await getStockProduct(product.id)
    assert(stockedProduct)
    assert.deepEqual((await getProductBuyingEstimates([stockedProduct]))[product.id], {
      piece: { amountMinor: 7_000, source: 'sameUnit' },
      [pack]: { amountMinor: 50_000, source: 'sameUnit' },
    })
    const stockCosts = await getCheckoutStockCosts([stockedProduct])
    const estimate = estimateCartCosts(stockCosts, [
      { ...items[0], piecesPerUnit: 10 }, { ...items[1], piecesPerUnit: 1 },
    ])
    assert.deepEqual(estimate, [
      { amountMinor: 50_000, source: 'sameUnit' },
      { amountMinor: 14_000, source: 'sameUnit' },
    ])
    const historicalCosts = estimateCartCosts(stockCosts, [{ ...items[1], piecesPerUnit: 1 }], false)
    assert.deepEqual(historicalCosts, [{ amountMinor: 14_000, source: 'sameUnit' }])
    assert.deepEqual(estimateStockCost(stockCosts[product.id], 12), { amountMinor: 64_000, source: 'stock' })
    assert.deepEqual(estimateStockCost(stockCosts[product.id], 21), { amountMinor: 127_000, source: 'estimated' })
    assert.equal(estimateStockCost({ ...stockCosts[product.id], fallback: null }, 21), undefined)
    const [sale, retry] = await Promise.all([
      finalizeInvoice(input, { cashAccount: 'cash' }), finalizeInvoice(input, { cashAccount: 'cash' }),
    ])
    assert.equal(sale.id, retry.id)
    assert.equal(sale.customerSnapshotName, customer.name)
    assert.deepEqual(sale.items.map((item) => item.cost?.totalCostMinor), [50_000, 14_000])
    assert.deepEqual(sale.items.map((item) => item.cost?.totalCostMinor), estimate.map((cost) => cost?.amountMinor))
    assert.deepEqual(sale.items.map((item) => item.stock?.pieces), [10, 2])
    const selling = await getProductSellingHistory(product)
    assert.deepEqual(selling.units.find(({ key }) => key === pack), {
      key: pack, name: 'Pack of 10', piecesPerUnit: 10, minMinor: 95_000, maxMinor: 95_000, averageMinor: 95_000,
      netMinor: 95_000, quantityMilliunits: 1_000,
    })
    assert(selling.recent.every(({ invoiceId }) => invoiceId === sale.id))
    assert.equal(selling.recent.length, 2)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 8)
    assert.equal((await getStockHistory({ person: customer.id, page: 1 })).totalDocs, 2)

    const failed = { ...input, idempotencyKey: randomUUID() }
    await assert.rejects(finalizeInvoiceWithSettlement(failed, {}, {
      accountIdempotencyKey: randomUUID(), personId: customer.id,
      initialPayment: { amountMinor: 500_000, idempotencyKey: randomUUID(), paymentMethod: 'cash' },
    }), /less than/)
    assert.equal(await findByIdempotencyKey(failed.idempotencyKey), null)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 8)

    await addServiceBoardColumn(product.id)
    boardColumns.push(product.id)
    const boardSale = await createServiceBoardSale({ cashAccount: 'cash', idempotencyKey: randomUUID(), items: [items[0]] })
    assert.equal(boardSale.items[0].cost?.totalCostMinor, 50_000)
    assert.equal(boardSale.items[0].cost?.stockCostMinor, 70_000)
    assert.equal(boardSale.items[0].stock?.estimated, true)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, -2)
    const board = await getServiceBoardView()
    const column = board.columns.find(({ product: item }) => item.id === product.id)
    assert.equal(column?.summary.todayQuantityMilliunits, 22_000)
    const report = await getBusinessReport({ period: 'today' })
    assert(report.summary.directCostMinor >= 114_000)

    await postStockPurchase({ ...first, id: randomUUID(), items: [{ ...first.items[0], unitPriceMinor: 80_000 }] })
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 8)
    const older = { entrySource: 'paperBackfill' as const, issuedAt: new Date(dateInputToISOString('2026-10-01', market)) }
    const historical = await finalizeInvoiceWithSettlement({
      ...input, items: [items[1]], adjustedSubtotalMinor: 23_000, idempotencyKey: randomUUID(),
    }, older).then(({ invoice }) => invoice)
    assert.equal(historical.issuedAt, older.issuedAt.toISOString())
    assert.equal(historical.customerSnapshotName, customer.name)
    assert.equal(historical.totalMinor, 23_000)
    assert.equal(historical.items[0].stock?.posted, false)
    assert.equal(historical.items[0].cost?.totalCostMinor, historicalCosts[0]?.amountMinor)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 8)
    const deducted = await finalizeInvoice({ ...input, items: [items[1]], idempotencyKey: randomUUID() }, { ...older, deductHistoricalStock: true })
    assert.equal(deducted.items[0].stock?.posted, true)
    assert.equal(deducted.items[0].cost?.totalCostMinor, 14_000)
    assert.equal(deducted.items[0].cost?.stockCostMinor, 16_000)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 6)
  })

  it('keeps Saudi purchase VAT out of sold cost, validates counts, and rolls back an invalid purchase', async () => {
    const market = await configure('SA')
    const product = await enable((await newProduct('SA stock fixture')).id)
    const supplier = await newPerson('SA stock vendor')
    const before = await getBusinessReport({ period: 'today' })
    const count = { id: randomUUID(), productId: product.id, countedPieces: 2, expectedRevision: 0, note: 'Opening count' }
    const opening = await adjustStockCount(count)
    assert.equal(opening.quantityPieces, 2)
    assert.equal(opening.costMinor, 8_000)
    assert.equal((await adjustStockCount(count)).id, count.id)
    await assert.rejects(adjustStockCount({ ...count, id: randomUUID(), countedPieces: 3 }), /Stock changed/)
    const request = {
      id: randomUUID(), paymentMode: 'later' as const, supplierId: supplier.id,
      items: [{ productId: product.id, unitKey: 'piece', quantity: 3, unitPriceMinor: 11_500, excludedVatMinor: 4_500 }],
    }
    await assert.rejects(postStockPurchase({ ...request, dueDate: '2020-01-01' }), /due date/)
    assert.equal(await getStockPurchase(request.id), null)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 2)
    const purchase = await postStockPurchase(request)
    assert.equal(purchase.totalMinor, 34_500)
    assert.equal(purchase.currencyCode, 'SAR')
    assert.equal((await getRestockPrices([product]))[stockUnitIdentity(product.id, 'piece')], 11_500)
    assert.deepEqual((await getProductBuyingEstimates([product]))[product.id], {
      piece: { amountMinor: 10_000, source: 'sameUnit' },
      [pack]: { amountMinor: 100_000, source: 'allPurchases' },
    })
    assert.equal((await getStockPurchase(purchase.id))?.remaining, 34_500)
    assert.equal((await getBusinessReport({ period: 'today' })).summary.expenseMinor, before.summary.expenseMinor)
    const sale = await finalizeInvoice({ idempotencyKey: randomUUID(), invoiceType: 'simplified', items: [
      { productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 5_000, unitPriceMinor: 12_000 },
    ] }, { cashAccount: 'bank' })
    assert.equal(sale.items[0].cost?.totalCostMinor, 50_000)
    assert.equal(sale.items[0].cost?.stockCostMinor, 38_000)
    assert.equal(sale.vatMinor, 9_000)
    assert(sale.qrPayload)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 0)
    assert.equal((await getCashReport({ period: 'today' }, market, 1)).activity.breakdown.stockPurchasesPaid.bankMinor, 0)
    const today = todayDateInput(market)
    const openingId = dailyOpeningId(market, today)
    const db = await getPayload({ config })
    await db.create({ collection: 'cash-ledger', data: {
      id: openingId, kind: 'opening', effectiveAt: dateInputToISOString(today, market),
      bankMinor: 0, cashMinor: 0, countryCode: market.countryCode, currencyCode: market.currencyCode,
    } })
    try {
      const paid = await postStockPurchase({
        id: randomUUID(), paymentMode: 'paid', paymentAccount: 'bank',
        items: [{ productId: product.id, unitKey: 'piece', quantity: 1, unitPriceMinor: 65_000, excludedVatMinor: 5_000 }],
      })
      const dated = await getDailyStockPayments(market, today)
      assert.equal(dated.find(({ purchaseId }) => purchaseId === paid.id)?.amountMinor, 65_000)
      assert.equal((await getCashReport({ period: 'today' }, market, 1)).activity.breakdown.stockPurchasesPaid.bankMinor, -65_000)
    } finally {
      await db.delete({ collection: 'cash-ledger', id: openingId })
    }
  })

  it('weights same-unit purchases and converts all purchases by physical piece only for the fallback', async () => {
    const market = await configure('BD')
    const product = await enable((await newProduct('Mixed purchase prices')).id)
    const dozen = randomUUID()
    const definition = await createStockUnitDefinition({ name: 'Dozen', pieces: 12 })
    const configured = await saveStockSettings({
      productId: product.id,
      trackStock: true,
      units: [
        ...stockUnits(product).map((unit) => ({ ...unit, externalCode: unit.externalCode ?? undefined,
          useFallbackCost: unit.useFallbackCost ?? undefined })),
        { key: dozen, definitionId: definition.id, buy: false, sell: true, priceMinor: 12_000 },
      ],
    })
    const buy = (unitKey: string, quantity: number, unitPriceMinor: number, supplierDate?: string) =>
      postStockPurchase({ id: randomUUID(), paymentMode: 'paid', paymentAccount: 'cash', supplierDate,
        items: [{ productId: product.id, unitKey, quantity, unitPriceMinor }] })
    const date = todayDateInput(market, new Date('2026-01-31T18:10:00Z'))
    const first = await buy('piece', 10, 400, date)
    await buy('piece', 30, 600)
    await buy(pack, 1, 3_040)

    const buying = await getProductBuyingHistory(configured)
    assert.deepEqual(buying.units.find(({ key }) => key === 'piece'), {
      key: 'piece', name: 'Piece', pieces: 1,
      observed: { minMinor: 400, maxMinor: 600, averageMinor: 550 }, allPurchasesMinor: 501, fallbackMinor: 4_000,
      useFallbackCost: false, weighted: { amountMinor: 550, source: 'sameUnit' },
    })
    assert.equal(buying.chart.piece[0].number, first.number)
    assert.equal(buying.chart.piece[0].date, dateInputToISOString(date, market))
    assert.deepEqual(buying.chart.piece.map(({ priceMinor }) => priceMinor), [400, 600])
    assert.deepEqual((await getProductBuyingEstimates([configured]))[product.id], {
      piece: { amountMinor: 550, source: 'sameUnit' },
      [pack]: { amountMinor: 3_040, source: 'sameUnit' },
      [dozen]: { amountMinor: 6_010, amountSubminor: 60_096_000, source: 'allPurchases' },
    })

    const free = await createProduct({
      nameEnglish: 'Free stock', priceMinor: 100, priceIncludesVat: false, vatCategory: 'exempt', trackStock: true,
    })
    products.push(free.id)
    await postStockPurchase({ id: randomUUID(), paymentMode: 'paid',
      items: [{ productId: free.id, unitKey: 'piece', quantity: 1, unitPriceMinor: 0 }] })
    assert.deepEqual((await getProductBuyingEstimates([free]))[free.id].piece, { amountMinor: 0, source: 'sameUnit' })
  })

  it('keeps reference limits independent of sale prices and recalculates only weighted profit on purchase correction', async () => {
    await configure('SA')
    const product = await newProduct('Weighted profit, returns and limits')
    const unit = {
      key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 1_500,
      minSellingPriceMinor: 1_300, maxSellingPriceMinor: 1_700, fallbackCostMinor: 700,
    }
    const settings = { productId: product.id, trackStock: true, units: [unit] }
    await saveStockSettings({ ...settings, units: [{ ...unit, externalCode: '826347' }] })
    await assert.rejects(saveStockSettings({ ...settings, units: [{ ...unit, minSellingPriceMinor: 1_800 }] }), /Minimum selling price/)
    const buy = (unitPriceMinor: number) => postStockPurchase({
      id: randomUUID(), paymentMode: 'paid', paymentAccount: 'cash',
      items: [{ productId: product.id, unitKey: 'piece', quantity: 2, unitPriceMinor }],
    })
    await buy(800)
    const purchase = await buy(1_200)
    const sell = (unitPriceMinor: number) => finalizeInvoice({
      idempotencyKey: randomUUID(), invoiceType: 'simplified',
      items: [{ productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 1_000, unitPriceMinor }],
    }, { cashAccount: 'cash' })
    const before = await getBusinessReport({ period: 'today' })
    const sale = await sell(1_200)
    assert.equal(sale.items[0].netMinor, 1_200)
    assert.equal(sale.items[0].vatMinor, 180)
    assert.equal(sale.items[0].cost?.totalCostMinor, 1_000)
    assert.equal(sale.items[0].cost?.stockCostMinor, 800)
    const configured = await saveStockSettings({ ...settings, units: [{ ...unit, useFallbackCost: true }] })
    const [saved] = stockUnits(configured)
    assert.deepEqual([saved.priceMinor, saved.minSellingPriceMinor, saved.maxSellingPriceMinor], [1_500, 1_300, 1_700])
    assert.equal(findScan([configured], '826347', 'sell')?.product.id, product.id)
    const override = await sell(2_000)
    assert.equal(override.items[0].cost?.totalCostMinor, 700)
    assert.equal(override.items[0].netMinor, 2_000)
    const after = await getBusinessReport({ period: 'today' })
    assert.equal(after.summary.directCostMinor - before.summary.directCostMinor, 1_700)
    assert.equal(after.summary.grossProfitMinor - before.summary.grossProfitMinor, 1_500)
    const correction = {
      requestId: randomUUID(), purchaseId: purchase.id, expectedUpdatedAt: purchase.updatedAt,
      items: [{ id: purchase.items[0].id!, productId: product.id, unitKey: 'piece', quantity: 2, unitPriceMinor: 1_400 }],
    }
    const preview = await previewPurchaseCorrection(correction)
    assert.equal(preview.profitChange, -100)
    await correctStockPurchase({ ...correction, confirmDirectPayment: true }, preview.fingerprint)
    const credit = await issueInvoiceCredit({
      invoiceId: sale.id, requestId: randomUUID(), kind: 'return', reason: 'إرجاع',
      items: [{ invoiceItemId: sale.items[0].id!, quantityMilliunits: 1_000, restock: true }],
    })
    assert.equal(credit.items[0].directCostMinor, 1_100)
    assert.equal(credit.items[0].stockCostMinor, 800)
    const returned = await getBusinessReport({ period: 'today' })
    assert.equal(returned.summary.directCostMinor - before.summary.directCostMinor, 700)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, 3)
  })

  it('uses a direct purchase for the purchased pieces and the weighted rate for the rest of the cart', async () => {
    await configure('BD')
    const product = await enable((await newProduct('Mixed checkout purchase')).id)
    await postStockPurchase({ id: randomUUID(), paymentMode: 'paid', paymentAccount: 'cash',
      items: [{ productId: product.id, unitKey: 'piece', quantity: 1, unitPriceMinor: 800 }] })
    const item = { productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 2_000, unitPriceMinor: 1_500 }
    const cart = [{ ...item, piecesPerUnit: 1 }]
    const draft = { id: randomUUID(), paymentMode: 'paid' as const, paymentAccount: 'cash' as const,
      items: [{ productId: product.id, unitKey: 'piece', quantity: 1, lineTotalMinor: 1_200 }] }
    const current = (await getStockProduct(product.id))!
    const preview = previewCheckoutPurchase([current], await getCheckoutStockCosts([current]), stockSalePiecesByProduct(cart), draft)
    assert.equal(estimateCartCosts(preview.costs!, cart)[0]?.amountMinor, 2_200)
    const sale = await finalizeCheckoutSale({ idempotencyKey: randomUUID(), invoiceType: 'sales', items: [item] },
      { cashAccount: 'cash' }, undefined, draft)
    assert.equal(sale.invoice.items[0].cost?.totalCostMinor, 2_200)
    assert.equal(sale.invoice.items[0].cost?.stockCostMinor, 2_000)
  })

  it('uses the checked fallback for profit while retaining actual inventory costs', async () => {
    await configure('SA')
    const product = await createProduct({
      nameEnglish: 'Buying price fixture', priceMinor: 5_000, priceIncludesVat: false, vatCategory: 'standard', trackStock: true,
    })
    products.push(product.id)
    const save = (useFallbackCost: boolean, fallbackCostMinor: number | null = 700) => saveStockSettings({
      productId: product.id, trackStock: true, units: [{
        key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 5_000, fallbackCostMinor, useFallbackCost,
        minSellingPriceMinor: 4_500, maxSellingPriceMinor: 5_500,
      }],
    })
    const buyingPrice = async (current: typeof product) => (await getProductBuyingEstimates([current]))[product.id].piece
    assert.equal(await buyingPrice(product), undefined)
    await assert.rejects(save(true, null), /fallback buying cost/)
    const withFallback = await save(false)
    assert.deepEqual(await buyingPrice(withFallback), { amountMinor: 700, source: 'configured' })
    const withOverride = await save(true, 0)
    assert.deepEqual(await buyingPrice(withOverride), { amountMinor: 0, source: 'fallback' })
    await postStockPurchase({ id: randomUUID(), paymentMode: 'paid', paymentAccount: 'cash', items: [{
      productId: product.id, unitKey: 'piece', quantity: 2, unitPriceMinor: 1_150, excludedVatMinor: 300,
    }] })
    const manual = (await getStockProduct(product.id))!
    assert.deepEqual(await buyingPrice(manual), { amountMinor: 0, source: 'fallback' })
    assert.equal((await getRestockPrices([manual]))[stockUnitIdentity(product.id, 'piece')], 1_150)
    const before = await getBusinessReport({ period: 'today' })
    const sale = await finalizeInvoice({ idempotencyKey: randomUUID(), invoiceType: 'simplified', items: [{
      productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 1_000, unitPriceMinor: 5_000,
    }] })
    assert.equal(sale.items[0].cost?.totalCostMinor, 0)
    assert.equal(sale.items[0].cost?.stockCostMinor, 1_000)
    const after = await getBusinessReport({ period: 'today' })
    assert.equal(after.summary.directCostMinor - before.summary.directCostMinor, 0)
    assert.equal(after.summary.operatingProfitMinor - before.summary.operatingProfitMinor, 5_000)
    const automatic = await save(false, 0)
    assert.equal(stockUnits(automatic)[0].fallbackCostMinor, 0)
    assert.deepEqual(await buyingPrice(automatic), { amountMinor: 1_000, source: 'sameUnit' })
  })

  it('counts full, delayed, and partial stock payments on their Dhaka payment dates', async (test) => {
    const market = await configure('BD')
    const product = await enable((await newProduct('Stock payments by date')).id)
    const supplier = await newPerson('Dated stock supplier')
    const purchaseDay = '2026-11-27'
    const laterDay = '2026-11-28'
    test.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-27T17:59:00Z') })
    assert.equal(todayDateInput(market), purchaseDay)
    const items = (price: number) => [{ productId: product.id, unitKey: 'piece', quantity: 1, unitPriceMinor: price }]
    const direct = await postStockPurchase({
      id: randomUUID(), items: items(10_000), paymentMode: 'paid', paymentAccount: 'cash',
    })
    const paidSupplier = await postStockPurchase({
      id: randomUUID(), items: items(5_000), supplierId: supplier.id, paymentMode: 'paid', paymentAccount: 'cash',
    })
    const partial = await postStockPurchase({
      id: randomUUID(), items: items(20_000), supplierId: supplier.id,
      paymentMode: 'partial', paidMinor: 7_000, paymentAccount: 'cash',
    })
    const unpaid = await postStockPurchase({
      id: randomUUID(), items: items(8_000), supplierId: supplier.id, paymentMode: 'later',
    })
    const paidThatDay = async () => new Map((await getDailyStockPayments(market, purchaseDay))
      .map(({ purchaseId, amountMinor }) => [purchaseId, amountMinor]))
    assert.deepEqual(await paidThatDay(), new Map([[direct.id, 10_000], [paidSupplier.id, 5_000], [partial.id, 7_000]]))

    test.mock.timers.setTime(Date.parse('2026-11-27T18:01:00Z'))
    assert.equal(todayDateInput(market), laterDay)
    const settle = async (id: string, amountMinor: number) => {
      const purchase = await getStockPurchase(id)
      assert(purchase?.account)
      return createMoneyPayment({
        accountId: purchase.account.id, amountMinor, idempotencyKey: randomUUID(), paymentDate: laterDay, paymentMethod: 'cash',
      })
    }
    await settle(unpaid.id, 8_000)
    const lastPayment = await settle(partial.id, 13_000)
    assert.deepEqual(await paidThatDay(), new Map([[direct.id, 10_000], [paidSupplier.id, 5_000], [partial.id, 7_000]]))
    const paidLater = async () => new Map((await getDailyStockPayments(market, laterDay))
      .map(({ purchaseId, amountMinor }) => [purchaseId, amountMinor]))
    assert.deepEqual(await paidLater(), new Map([[partial.id, 13_000], [unpaid.id, 8_000]]))
    test.mock.timers.tick(1_000)
    assert.equal((await getCashReport({ period: 'today' }, market, 1)).activity.breakdown.stockPurchasesPaid.cashMinor, -21_000)
    await voidMoneyPayment(lastPayment.id, 'Reversed')
    assert.deepEqual(await paidLater(), new Map([[unpaid.id, 8_000]]))
    assert.equal((await getCashReport({ period: 'today' }, market, 1)).activity.breakdown.stockPurchasesPaid.cashMinor, -8_000)
  })
})
