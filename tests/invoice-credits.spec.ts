import config from '@payload-config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, it } from 'node:test'
import { getPayload } from 'payload'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { CreditNoteDocument } from '@/components/invoices/CreditNoteDocument'
import { CashSummaryDocument } from '@/components/cash/CashSummaryDocument'
import { ReportSalesPayments } from '@/components/reports/ReportSalesPayments'
import { dateInputToISOString, shiftCalendarDate, todayDateInput } from '@/lib/calendar'
import { salesReceivedAfterRefunds } from '@/lib/cash'
import { cashDrawerFigures, cashSummaryFigures } from '@/lib/cash-summary-view'
import { calculateCreditItems } from '@/lib/invoice-credit'
import { dictionaryForLocale } from '@/lib/localization'
import { MARKET_PROFILES } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import { buildMoneyStatement } from '@/lib/money-statement'
import { decodeZatcaQr } from '@/lib/zatca-qr'
import { getBusinessReport } from '@/services/business-reporting'
import { postInvoiceReceipt } from '@/services/cash-postings'
import { getCashReport } from '@/services/cash-report'
import { confirmBankReceipt, getCashSaleReview } from '@/services/cash-sale-review'
import { getProductSellingHistory } from '@/services/product-pricing'
import { getInventorySnapshot } from '@/services/inventory-stats'
import { createEmployee } from '@/services/employees'
import { getInvoiceCreditContext, issueInvoiceCredit, recordInvoiceRefund } from '@/services/invoice-credits'
import { finalizeInvoice } from '@/services/invoices'
import { createMoneyPayment, createMoneyPerson, getInvoiceMoneyAccount, getInvoicePaymentSummaries, getMoneyLedgerSummary, updateMoneyRecordDetails, updateReceivedMoneyPaymentAmount } from '@/services/money'
import { getMoneyRecord } from '@/services/money-record'
import { getPayrollDashboard, saveCompensationPlan } from '@/services/payroll'
import { createProduct } from '@/services/products'
import { getReportSalesPayments } from '@/services/report-sales-payments'
import { finalizeInvoiceWithSettlement } from '@/services/sale-settlement'
import { getSalesDashboard } from '@/services/sales-reporting'
import { updateShopSettings } from '@/services/settings'
import { adjustStockCount, getStockProduct, saveStockSettings } from '@/services/stock'
import { withStockTransaction } from '@/services/stock-ledger'
import type { FinalizeInvoiceInput } from '@/lib/pos-types'
import type { Invoice } from '@/payload-types'

const market = MARKET_PROFILES.SA
const reason = 'إرجاع بضاعة'

function item(amount = 10_000, vatCategory = 'standard' as const) {
  return { descriptionEnglish: 'Fixture item', descriptionArabic: 'صنف الاختبار', unitPriceMinor: amount,
    quantityMilliunits: 1_000, priceIncludesVat: false, vatCategory }
}

function sale(items: FinalizeInvoiceInput['items'] = [item()]): FinalizeInvoiceInput {
  return { idempotencyKey: randomUUID(), invoiceType: 'simplified', items }
}

describe('Saudi invoice credits and refunds', () => {
  const ids = { invoice: [] as string[], credit: [] as string[], person: [] as string[], employee: [] as string[], product: [] as string[] }

  async function configure() {
    await updateShopSettings({ countryCode: 'SA', sellerNameEnglish: 'Credit fixture', sellerNameArabic: 'متجر الاختبار',
      businessAddress: 'Riyadh', vatNumber: '310000000000003' })
  }

  async function paid(input: FinalizeInvoiceInput, at: Date) {
    return withStockTransaction(async (req) => {
      const invoice = await finalizeInvoice(input, { issuedAt: at, unpaid: true }, req)
      ids.invoice.push(invoice.id)
      await postInvoiceReceipt(req, invoice, 'cash', at.toISOString())
      return invoice
    })
  }

  async function credit(invoice: Invoice, at: Date) {
    const request = { invoiceId: invoice.id, kind: 'reverse' as const, requestId: randomUUID(), reason }
    const note = await issueInvoiceCredit(request, undefined, at)
    ids.credit.push(note.id)
    assert.equal((await issueInvoiceCredit(request, undefined, at)).id, note.id)
    return note
  }

  afterEach(async () => {
    const db = await getPayload({ config })
    for (const id of ids.credit.splice(0)) {
      const { docs } = await db.find({ collection: 'invoice-refunds', depth: 0, where: { note: { equals: id } } })
      for (const refund of docs) {
        await db.delete({ collection: 'cash-ledger', where: { source: { in: [`refund:${refund.id}`, `refundVat:${refund.id}`] } } })
        await db.delete({ collection: 'invoice-refunds', id: refund.id })
      }
      await db.delete({ collection: 'cash-ledger', where: { source: { equals: `creditVat:${id}` } } })
      await db.delete({ collection: 'stock-movements', where: { creditNote: { equals: id } } })
      await db.delete({ collection: 'invoice-credit-notes', id })
    }
    for (const id of ids.invoice.splice(0)) {
      const { docs } = await db.find({ collection: 'money-accounts', depth: 0, where: { invoice: { equals: id } } })
      for (const account of docs) {
        const { docs: payments } = await db.find({ collection: 'money-payments', depth: 0, where: { account: { equals: account.id } } })
        for (const payment of payments) {
          await db.delete({ collection: 'cash-ledger', where: { source: { equals: `payment:${payment.id}` } } })
          await db.delete({ collection: 'money-payments', id: payment.id })
        }
        await db.delete({ collection: 'money-accounts', id: account.id })
      }
      await db.delete({ collection: 'cash-ledger', where: { source: { equals: `sale:${id}` } } })
      await db.delete({ collection: 'stock-movements', where: { invoice: { equals: id } } })
      await db.delete({ collection: 'invoices', id })
    }
    for (const id of ids.employee.splice(0)) {
      await db.delete({ collection: 'employee-commission-rates', where: { employee: { equals: id } } })
      await db.delete({ collection: 'employees', id })
    }
    for (const id of ids.product.splice(0)) await db.delete({ collection: 'products', id })
    for (const id of ids.person.splice(0)) await db.delete({ collection: 'money-people', id })
  })

  it('reduces the unpaid amount first, records refunds on their payment day, and reconciles the document and reports', async () => {
    await configure()
    const person = await createMoneyPerson({ name: 'Credit customer' })
    ids.person.push(person.id)
    const { invoice, account, initialPayment } = await finalizeInvoiceWithSettlement(sale(), {}, {
      personId: person.id, accountIdempotencyKey: randomUUID(), initialPayment: {
        amountMinor: 5_000, idempotencyKey: randomUUID(), paymentMethod: 'cash',
      },
    })
    ids.invoice.push(invoice.id)
    assert.equal((await getInvoiceMoneyAccount(invoice.id))?.remainingMinor, 6_500)
    const now = new Date(Date.now() + 2_000)
    const note = await credit(invoice, now)
    assert.equal(note.totalMinor, 11_500)
    assert.equal(note.refundDueMinor, 5_000)
    assert.equal(decodeZatcaQr(note.qrPayload!).vatTotal, '15.00')
    assert.equal((await getInvoiceMoneyAccount(invoice.id))?.remainingMinor, 0)
    const ledger = await getMoneyRecord(account!.id)
    assert.deepEqual(ledger?.rows.map(({ balanceMinor }) => balanceMinor), [11_500, 6_500, 0])
    assert.equal(ledger?.rows[2].kind, 'credit')
    const statement = buildMoneyStatement(ledger!.rows, 'confirmed', market, {
      from: todayDateInput(market), to: todayDateInput(market, now), includeNotes: false, includeVoided: false,
    })!
    assert.deepEqual([statement.addedMinor, statement.paidMinor, statement.creditMinor, statement.closingMinor], [11_500, 5_000, -6_500, 0])
    await updateMoneyRecordDetails(account!.id, { title: 'Corrected delivery', note: 'Reference only', reference: '' })
    const updated = await getMoneyRecord(account!.id)
    assert.equal(updated?.view.account.title, 'Corrected delivery')
    assert.deepEqual(updated?.rows, ledger?.rows)
    await assert.rejects(createMoneyPayment({ accountId: account!.id, amountMinor: 1, idempotencyKey: randomUUID(),
      paymentDate: todayDateInput(market), paymentMethod: 'cash' }), /remaining amount/)
    await assert.rejects(updateReceivedMoneyPaymentAmount({ paymentId: initialPayment!.id, amountMinor: 4_500, expectedAmountMinor: 5_000 }), /credit note/)

    const before = new Date(now.getTime() - 1)
    assert.equal((await getMoneyLedgerSummary('owedToUs', {}, before)).invoiceRemainingMinor -
      (await getMoneyLedgerSummary('owedToUs', {}, new Date(now.getTime() + 1))).invoiceRemainingMinor, 6_500)
    const noteDay = todayDateInput(market, now)
    const later = new Date(Date.parse(dateInputToISOString(shiftCalendarDate(noteDay, 1), market)) + 1_000)
    const noteRange = { period: 'custom', startDate: noteDay, endDate: noteDay } as const
    const noteDayCash = await getCashReport(noteRange, market, 'all', new Date(now.getTime() + 1))
    assert.deepEqual(noteDayCash.activity.breakdown.refundsPaid, { cashMinor: 0, bankMinor: 0 })
    const report = await getBusinessReport(noteRange, 'en', true, new Date(now.getTime() + 1))
    assert.equal(report.summary.creditsMinor, 11_500)
    assert.equal(report.profitBySource.cashMinor + report.profitBySource.bankMinor + report.profitBySource.otherMinor,
      report.summary.operatingProfitMinor)
    assert.ok(report.sales.some((event) => event.invoiceId === note.id && event.originalInvoiceId === invoice.id && event.totalMinor === -11_500))
    const markup = renderToStaticMarkup(createElement(CreditNoteDocument, { note, original: invoice }))
    assert.match(markup, /Simplified Tax Credit Note/)
    assert.ok(markup.includes(invoice.invoiceNumber))
    assert.ok(markup.includes(reason))

    const request = { noteId: note.id, requestId: randomUUID(), amountMinor: 2_000, account: 'bank' as const }
    const refund = await recordInvoiceRefund(request, later)
    assert.equal((await recordInvoiceRefund(request, later)).id, refund.id)
    await assert.rejects(recordInvoiceRefund({ ...request, requestId: randomUUID(), amountMinor: 3_001 }, later), /greater/)
    const laterDay = todayDateInput(market, later)
    const laterCash = await getCashReport({ period: 'custom', startDate: laterDay, endDate: laterDay }, market, 'all', new Date(later.getTime() + 1))
    assert.equal(laterCash.activity.breakdown.refundsPaid.bankMinor, -(2_000 - refund.vatMinor))
    assert.equal(laterCash.moneyOut.refundsMinor, 2_000 - refund.vatMinor)
    assert.ok(laterCash.activity.history.some(({ creditNoteId, invoiceId }) => creditNoteId === note.id && invoiceId === invoice.id))
    assert.equal((await getMoneyLedgerSummary('weOwe', {}, new Date(later.getTime() + 1))).remainingMinor -
      (await getMoneyLedgerSummary('weOwe', {}, before)).remainingMinor, 3_000)
  })

  it('releases cross-account VAT against the original cash and records the actual refund against Bank', async () => {
    await configure()
    const time = new Date(Date.now() - 2_000)
    const original = await paid(sale([item(), { ...item(), vatCategory: 'exempt' }]), time)
    const issuedAt = new Date(Date.now() + 100)
    const request = { invoiceId: original.id, kind: 'return' as const, reason, requestId: randomUUID(),
      items: [{ invoiceItemId: original.items[0].id!, quantityMilliunits: 1_000 }] }
    const note = await issueInvoiceCredit(request, undefined, issuedAt)
    ids.credit.push(note.id)
    assert.equal(note.refundVatMinor, 1_500)
    const paidAt = new Date(issuedAt.getTime() + 200)
    const outcomes = await Promise.allSettled([1, 2].map(() => recordInvoiceRefund({
      noteId: note.id, amountMinor: 11_500, requestId: randomUUID(), account: 'bank',
    }, paidAt)))
    assert.equal(outcomes.filter(({ status }) => status === 'fulfilled').length, 1)
    const today = todayDateInput(market, paidAt)
    const report = await getCashReport({ period: 'custom', startDate: today, endDate: today }, market, 'all', new Date(paidAt.getTime() + 1))
    assert.deepEqual(report.activity.breakdown.refundsPaid, { cashMinor: 0, bankMinor: -10_000 })
    assert.ok(report.activity.history.some(({ source, cashMinor, bankMinor }) =>
      source?.startsWith('refundVat:') && cashMinor === 1_500 && bankMinor === -1_500))
    const payments = await getReportSalesPayments({ filter: { period: 'custom', startDate: today, endDate: today },
      market, generatedAt: new Date(paidAt.getTime() + 1).toISOString() })
    assert.equal(payments.cash.salesPaymentAdjustmentMinor, 1_500)
    assert.equal(payments.bank.salesPaymentAdjustmentMinor, -1_500)
    assert.equal(payments.cash.remainingMinor, report.activity.net.cashMinor)
    assert.equal(payments.bank.remainingMinor, report.activity.net.bankMinor)
    const dashboard = await getSalesDashboard(new Date(paidAt.getTime() + 1))
    assert.deepEqual(dashboard.todayPayments.salesPaymentAdjustments, { cashMinor: 1_500, bankMinor: -1_500 })
    assert.equal(dashboard.todayReceipts.cashMinor - dashboard.todayPayments.byAccount.cashMinor +
      dashboard.todayPayments.salesPaymentAdjustments.cashMinor, payments.cash.remainingMinor)
    assert.equal(dashboard.todayReceipts.bankMinor - dashboard.todayPayments.byAccount.bankMinor +
      dashboard.todayPayments.salesPaymentAdjustments.bankMinor, payments.bank.remainingMinor)
  })

  it('rounds split-tender refund VAT once per cumulative refund', async () => {
    await configure()
    const person = await createMoneyPerson({ name: 'Split refund customer' })
    ids.person.push(person.id)
    const date = todayDateInput(market)
    const { invoice, account } = await finalizeInvoiceWithSettlement(sale([item(13)]), {}, {
      personId: person.id, accountIdempotencyKey: randomUUID(), initialPayment: {
        amountMinor: 7, idempotencyKey: randomUUID(), paymentMethod: 'cash',
      },
    })
    ids.invoice.push(invoice.id)
    assert.equal(invoice.vatMinor, 2)
    await createMoneyPayment({
      accountId: account!.id, amountMinor: 8, idempotencyKey: randomUUID(), paymentDate: date,
      paymentMethod: 'bank_transfer', bankName: 'Bank', transactionReference: 'Split refund', transferDate: date,
    })
    const at = new Date(Date.now() + 100)
    const note = await credit(invoice, at)
    assert.equal(note.refundVatMinor, 2)
    const first = await recordInvoiceRefund({ noteId: note.id, amountMinor: 8, account: 'cash', requestId: randomUUID() }, at)
    const last = await recordInvoiceRefund({ noteId: note.id, amountMinor: 7, account: 'bank', requestId: randomUUID() },
      new Date(at.getTime() + 1))
    assert.deepEqual([first.vatMinor, last.vatMinor], [1, 1])
    const cash = await getCashReport({ period: 'today' }, market, 'all', new Date(at.getTime() + 2))
    assert.deepEqual(cash.activity.breakdown.refundsPaid, { cashMinor: -7, bankMinor: -6 })
    assert.equal(cash.activity.net.cashMinor + cash.activity.net.bankMinor, 0)
  })

  it('shows receipts after a same-day refund and reduces profit only by the credit on the invoice', async () => {
    await configure()
    const salesAt = new Date(Date.now() - 1000)
    const invoice = await paid(sale([item(15_000)]), salesAt)
    const date = todayDateInput(market, salesAt)
    const filter = { period: 'custom', startDate: date, endDate: date } as const
    const before = await getBusinessReport(filter, 'en')
    const note = await issueInvoiceCredit({ invoiceId: invoice.id, kind: 'discount', reason, requestId: randomUUID(),
      items: [{ invoiceItemId: invoice.items[0].id!, netMinor: 3_500 }], refundAccount: 'cash',
    })
    ids.credit.push(note.id)
    const now = new Date()
    const business = await getBusinessReport(filter, 'en', true, now)
    const cash = await getCashReport(filter, market, 'all', now, undefined, 'total')
    const payments = await getReportSalesPayments(business)
    const dictionary = dictionaryForLocale('en')
    const copy = dictionary.cashSummary
    assert.equal(business.summary.grossSalesMinor - before.summary.grossSalesMinor, -4_025)
    assert.equal(business.summary.netSalesMinor - before.summary.netSalesMinor, -3_500)
    assert.equal(business.summary.vatMinor - before.summary.vatMinor, -525)
    assert.equal(business.summary.operatingProfitMinor - before.summary.operatingProfitMinor, -3_500)
    assert.equal(payments.cash.refundsMinor, 3_500)
    assert.equal(salesReceivedAfterRefunds(payments.cash), 11_500)
    assert.equal(payments.cash.remainingMinor, 11_500)
    assert.equal(cashDrawerFigures(cash, copy).cash.find(({ label }) => label === copy.cashAfterRefunds)?.value, 11_500)
    const figures = cashSummaryFigures(cash, business.summary, 'custom', dictionary, market)
    assert.equal(figures.sales.find(({ label }) => label === copy.netCashAfterRefunds)?.value, 11_500)
    assert.equal(figures.salesAfterPayments, 11_500)
    const pdf = renderToStaticMarkup(createElement(CashSummaryDocument, { cash, closing: null, dictionary, locale: 'en', report: business }))
    const report = renderToStaticMarkup(createElement(ReportSalesPayments, {
      payments, dictionary, excludesVat: true, money: (value) => (value / 100).toFixed(2),
    }))
    assert.match(pdf, /Cash sales after refunds \(excl\. VAT\)/)
    assert.match(report, /Sales receipts after refunds \(excl\. VAT\)<\/dt><dd[^>]*>115\.00/)
  })

  it('carries a paid receipt to a replacement without duplicating cash, then collects only a higher replacement difference', async () => {
    await configure()
    const at = new Date(Date.now() - 1_000)
    const original = await paid(sale(), at)
    const baseline = await getSalesDashboard()
    const input = { invoiceId: original.id, requestId: randomUUID(), kind: 'replace' as const, reason }
    const draft = { invoice: sale([item(8_000)]), cashAccount: 'cash' as const }
    const first = await issueInvoiceCredit(input, draft)
    ids.credit.push(first.id)
    const replacementId = moneyRelationId(first.replacement)!
    ids.invoice.push(replacementId)
    assert.equal((await issueInvoiceCredit(input, draft)).id, first.id)
    assert.equal(first.carriedMinor, 9_200)
    assert.equal(first.refundDueMinor, 2_300)
    const reportBeforeCredit = await getBusinessReport({ period: 'all' }, 'en', true, new Date(Date.parse(first.issuedAt) - 1))
    assert.ok(reportBeforeCredit.sales.every(({ invoiceId }) => invoiceId !== replacementId))
    const payload = await getPayload({ config })
    const replacement = await payload.findByID({ collection: 'invoices', id: replacementId, depth: 0 })
    assert.equal((await getInvoiceCreditContext(replacement)).tender.remainingMinor, 0)
    const after = await getSalesDashboard(new Date(Date.now() + 500))
    assert.deepEqual(after.todayReceipts, baseline.todayReceipts)
    assert.equal(after.today.totalMinor - baseline.today.totalMinor, -2_300)
    assert.equal(after.today.invoiceCount - baseline.today.invoiceCount, 1)

    const nextDraft = { invoice: sale([item(9_000)]), cashAccount: 'bank' as const }
    const second = await issueInvoiceCredit({ ...input, invoiceId: replacementId, requestId: randomUUID() }, nextDraft)
    ids.credit.push(second.id)
    ids.invoice.push(moneyRelationId(second.replacement)!)
    assert.equal(second.carriedMinor, 9_200)
    assert.equal(second.refundDueMinor, 0)
    const paidDifference = await getSalesDashboard(new Date(Date.now() + 500))
    assert.equal(paidDifference.todayReceipts.bankMinor - after.todayReceipts.bankMinor, 1_000)
  })

  it('keeps an excluding-VAT collection basis through a replacement and records only its pending Bank difference', async () => {
    await configure()
    const person = await createMoneyPerson({ name: 'Customer paying before VAT' })
    ids.person.push(person.id)
    const { invoice } = await finalizeInvoiceWithSettlement(sale(), {}, {
      personId: person.id, excludeInvoiceVat: true, accountIdempotencyKey: randomUUID(), initialPayment: {
        amountMinor: 5_000, idempotencyKey: randomUUID(), paymentMethod: 'cash',
      },
    })
    ids.invoice.push(invoice.id)
    const note = await issueInvoiceCredit({ invoiceId: invoice.id, requestId: randomUUID(), kind: 'replace', reason },
      { invoice: sale([item(8_000)]), cashAccount: 'bank', bankPending: true })
    ids.credit.push(note.id)
    const id = moneyRelationId(note.replacement)!
    ids.invoice.push(id)
    const payload = await getPayload({ config })
    const replacement = await payload.findByID({ collection: 'invoices', id, depth: 0 })
    assert.equal(replacement.totalMinor, 9_200)
    assert.equal(note.carriedMinor, 5_000)
    assert.equal((await getInvoicePaymentSummaries([replacement])).get(id)?.remainingMinor, 3_000)
    assert.equal((await getCashSaleReview(market)).pending.find((record) => record.id === id)?.totalMinor, 3_000)
    await confirmBankReceipt(id, todayDateInput(market), 3_000)
    assert.equal((await getInvoiceCreditContext(replacement)).tender.remainingMinor, 0)
    const cash = await getCashReport({ period: 'today' }, market, 'all', new Date(Date.now() + 500))
    assert.ok(cash.activity.history.some((row) => row.source === `sale:${id}` && row.bankMinor === 3_000))
  })

  it('rejects an invalid replacement atomically, restores chosen stock and reverses the original commission', async () => {
    await configure()
    const product = await createProduct({ nameEnglish: 'Return fixture', vatCategory: 'standard', priceIncludesVat: false, priceMinor: 10_000 })
    ids.product.push(product.id)
    await saveStockSettings({ productId: product.id, trackStock: true, units: [
      { key: 'piece', definitionId: 'piece', buy: true, sell: true, priceMinor: 10_000, fallbackCostMinor: 3_000 },
    ] })
    const employee = await createEmployee({ name: 'Credit employee' })
    ids.employee.push(employee.id)
    await saveCompensationPlan(employee.id, 'commission', null, [{ productId: product.id, rateBps: 2_000 }])
    const original = await paid({ ...sale([{ productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 2_000, unitPriceMinor: 10_000 }]), employeeId: employee.id }, new Date(Date.now() - 1_000))
    assert.equal((await getStockProduct(product.id))?.stockOnHand, -2)
    const request = { invoiceId: original.id, kind: 'replace' as const, reason, requestId: randomUUID() }
    await assert.rejects(issueInvoiceCredit(request, { invoice: { ...sale(), invoiceType: 'sales' } }), /tax invoice/)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, -2)
    assert.equal((await getInvoiceCreditContext(original)).notes.length, 0)
    const first = await issueInvoiceCredit({ ...request, kind: 'return', requestId: randomUUID(),
      items: [{ invoiceItemId: original.items[0].id!, quantityMilliunits: 1_000, restock: true }] })
    ids.credit.push(first.id)
    assert.equal(first.items[0].commissionMinor, 2_000)
    assert.equal(first.items[0].stockCostMinor, 3_000)
    assert.equal((await getStockProduct(product.id))?.stockOnHand, -1)
    const productSales = await getProductSellingHistory(product)
    assert.equal(productSales.units[0].quantityMilliunits, 1_000)
    assert.equal(productSales.units[0].netMinor, 10_000)
    assert.ok(productSales.recent.some((event) => event.creditNoteId === first.id))
    const payroll = await getPayrollDashboard({ mode: 'all', employeeId: employee.id })
    assert.equal(payroll.metrics.commissionEarnedMinor, 2_000)
    assert.equal(payroll.metrics.directCostMinor, 3_000)
    const remaining = calculateCreditItems(original, [first], { kind: 'reverse', items: [] })
    assert.equal(remaining[0].totalMinor, 11_500)
    await assert.rejects(issueInvoiceCredit({ ...request, kind: 'return', requestId: randomUUID(),
      items: [{ invoiceItemId: original.items[0].id!, quantityMilliunits: 2_000, restock: true }] }), /uncredited/)
  })

  it('values returned units at their original recorded sale cost', async () => {
    await configure()
    const product = await createProduct({ nameEnglish: 'Returned inventory fixture', priceMinor: 10000, priceIncludesVat: false,
      vatCategory: 'standard', trackStock: true })
    ids.product.push(product.id)
    const count = await adjustStockCount({ id: randomUUID(), productId: product.id, expectedRevision: 0,
      countedPieces: 2, unitCostMinor: 3000, note: 'Opening stock' })
    const payload = await getPayload({ config })
    try {
      const original = await paid(sale([{ productId: product.id, stockUnitKey: 'piece', quantityMilliunits: 2000, unitPriceMinor: 10000 }]), new Date(Date.now() - 1000))
      assert.equal((await getInventorySnapshot(market, product.id)).rows[0].stockCostMinor, 0)
      const note = await issueInvoiceCredit({ invoiceId: original.id, kind: 'return', reason, requestId: randomUUID(),
        items: [{ invoiceItemId: original.items[0].id!, quantityMilliunits: 1000, restock: true }] })
      ids.credit.push(note.id)
      const row = (await getInventorySnapshot(market, product.id)).rows[0]
      assert.deepEqual([row.pieces, row.stockCostMinor, row.sellingValueMinor, row.grossProfitMinor], [1, 3000, 10000, 7000])
    } finally {
      await payload.delete({ collection: 'stock-movements', id: count.id })
    }
  })
})
