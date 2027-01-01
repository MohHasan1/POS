import config from '@payload-config'
import { salesWithCredits, type CreditSale } from '@/lib/credit-sales'
import { sql, type SQLiteAdapter } from '@payloadcms/db-sqlite'
import { soldStockQuantity } from '@/lib/stock'
import { getPayload, type Payload } from 'payload'

import type { DashboardSalesPeriod, SalesDashboard, SalesPeriodMetric, TopServiceMetric } from '@/lib/service-board-types'
import { getPeriodBounds } from '@/lib/calendar'
import { cashPaymentTotals } from '@/lib/cash'
import { DEFAULT_MARKET, type MarketProfile, type SecondaryLanguage } from '@/lib/market'
import type { Invoice } from '@/payload-types'
import { getTodayCashActivity } from './cash-today-activity'
import { getMoneyLedgerSummary } from './money'
import { findInvoiceCredits, getCreditOriginals } from './invoice-credit-balances'
import { getShopSettings, marketContextFromSettings } from './settings'

function sqliteReportsDb({ db }: Payload) {
  return db.name === 'sqlite' ? (db as unknown as Pick<SQLiteAdapter, 'drizzle'>).drizzle : undefined
}

function salesMetric(invoiceCount: number, totalMinor: number, creditsMinor = 0): SalesPeriodMetric {
  return {
    averageMinor: invoiceCount === 0 ? 0 : Math.round((totalMinor + creditsMinor) / invoiceCount),
    invoiceCount,
    totalMinor,
    ...(creditsMinor && { creditsMinor }),
  }
}

function periodMetric(invoices: CreditSale<Invoice>[]): SalesPeriodMetric {
  return salesMetric(invoices.filter(({ originalInvoiceId }) => !originalInvoiceId).length,
    invoices.reduce((total, invoice) => total + invoice.totalMinor, 0),
    invoices.reduce((total, invoice) => invoice.originalInvoiceId ? total - invoice.totalMinor : total, 0))
}

function dashboardPeriod(invoices: Invoice[]): DashboardSalesPeriod {
  const gross = periodMetric(invoices)
  const vatMinor = invoices.reduce((total, invoice) => total + invoice.vatMinor, 0)
  return { ...gross, netMinor: gross.totalMinor - vatMinor }
}

function inRange(invoice: Invoice, start: Date, end: Date): boolean {
  const issuedAt = new Date(invoice.issuedAt).getTime()
  return issuedAt >= start.getTime() && issuedAt < end.getTime()
}

export function buildSalesDashboard(
  invoices: CreditSale<Invoice>[],
  now = new Date(),
  market: MarketProfile = DEFAULT_MARKET,
  secondaryLanguage: SecondaryLanguage = market.defaultSecondaryLanguage,
  cashMetrics = {
    moneyPaidMinor: 0, moneyReceivedMinor: 0, moneyToPayMinor: 0, moneyToReceiveMinor: 0,
    todayReceipts: { cashMinor: 0, bankMinor: 0 },
    todayPayments: { expensesMinor: 0, totalMinor: 0, byAccount: { cashMinor: 0, bankMinor: 0 } },
  },
): SalesDashboard {
  const bounds = getPeriodBounds(market, now)
  const today = invoices.filter((invoice) =>
    inRange(invoice, bounds.todayStart, bounds.nextDayStart),
  )
  const month = invoices.filter((invoice) =>
    inRange(invoice, bounds.monthStart, bounds.nextMonthStart),
  )
  const year = invoices.filter((invoice) =>
    inRange(invoice, bounds.yearStart, bounds.nextYearStart),
  )
  return {
    allTime: dashboardPeriod(invoices),
    month: dashboardPeriod(month),
    ...cashMetrics,
    today: dashboardPeriod(today),
    topServices: mostSoldProducts(month),
    year: dashboardPeriod(year),
    market,
    secondaryLanguage,
  }
}

type TopServiceInvoice = {
  items: Array<Pick<Invoice['items'][number], 'descriptionEnglish' | 'descriptionArabic' | 'descriptionBangla' |
    'quantityMilliunits' | 'stock' | 'totalMinor'>>
}

function mostSoldProducts(invoices: TopServiceInvoice[]): TopServiceMetric[] {
  const topServices = new Map<string, TopServiceMetric>()
  for (const invoice of invoices) {
    for (const item of invoice.items) {
      const key = `${item.descriptionEnglish}\u0000${item.descriptionArabic}`
      const current = topServices.get(key) || {
        nameArabic: item.descriptionArabic || undefined,
        nameBangla: item.descriptionBangla || undefined,
        nameEnglish: item.descriptionEnglish,
        quantityMilliunits: 0,
        revenueMinor: 0,
      }
      current.quantityMilliunits += soldStockQuantity(item)
      current.revenueMinor += item.totalMinor
      topServices.set(key, current)
    }
  }

  return [...topServices.values()].filter(({ quantityMilliunits, revenueMinor }) => quantityMilliunits > 0 || revenueMinor > 0).sort(
    (a, b) =>
      b.quantityMilliunits - a.quantityMilliunits ||
      b.revenueMinor - a.revenueMinor ||
      a.nameEnglish.localeCompare(b.nameEnglish),
  ).slice(0, 5)
}

export function buildSalesThroughDate(
  invoices: CreditSale<Invoice>[],
  selectedDate = new Date(),
  market: MarketProfile = DEFAULT_MARKET,
): SalesPeriodMetric {
  const { nextDayStart } = getPeriodBounds(market, selectedDate)
  return periodMetric(
    invoices.filter((invoice) => new Date(invoice.issuedAt).getTime() < nextDayStart.getTime()),
  )
}

async function getAllInvoices(): Promise<Invoice[]> {
  const payload = await getPayload({ config })
  const invoices: Invoice[] = []
  let page = 1
  let totalPages = 1

  do {
    const result = await payload.find({
      collection: 'invoices',
      depth: 0,
      limit: 500,
      page,
      sort: '-issuedAt',
    })
    invoices.push(...result.docs)
    totalPages = result.totalPages
    page += 1
  } while (page <= totalPages)

  return invoices
}

export async function getSalesDashboard(now = new Date()): Promise<SalesDashboard> {
  const [payload, settings] = await Promise.all([getPayload({ config }), getShopSettings()])
  const market = marketContextFromSettings(settings)
  const bounds = getPeriodBounds(market.profile, now)
  const range = { start: bounds.todayStart.toISOString(), end: bounds.nextDayStart.toISOString() }
  const [moneyToReceive, moneyToPay, todayActivity] = await Promise.all([
    getMoneyLedgerSummary('owedToUs', range, now),
    getMoneyLedgerSummary('weOwe', range, now),
    getTodayCashActivity(payload, market.profile, now),
  ])
  const { expensesMinor, totalMinor } = cashPaymentTotals(todayActivity)
  const { salesPaymentAdjustments } = todayActivity
  const cashMetrics = {
    moneyReceivedMinor: moneyToReceive.paidMinor,
    moneyToReceiveMinor: moneyToReceive.invoiceRemainingMinor,
    moneyPaidMinor: moneyToPay.paidMinor,
    moneyToPayMinor: moneyToPay.remainingMinor,
    todayReceipts: todayActivity.salesReceived,
    todayMoneyOut: todayActivity.moneyOut,
    todayPayments: {
      expensesMinor,
      ...(todayActivity.refundsPaid.cashMinor || todayActivity.refundsPaid.bankMinor ? {
        refunds: { cashMinor: -todayActivity.refundsPaid.cashMinor, bankMinor: -todayActivity.refundsPaid.bankMinor },
      } : {}),
      ...(salesPaymentAdjustments.cashMinor || salesPaymentAdjustments.bankMinor ? { salesPaymentAdjustments } : {}),
      totalMinor,
      byAccount: {
        cashMinor: cashPaymentTotals(todayActivity, 'cashMinor').totalMinor,
        bankMinor: cashPaymentTotals(todayActivity, 'bankMinor').totalMinor,
      },
    },
  }
  const db = sqliteReportsDb(payload)
  if (db) {
    const monthStart = bounds.monthStart.toISOString()
    const monthEnd = bounds.nextMonthStart.toISOString()
    const totalsInPeriod = (start?: string, end?: string) => {
      const period = start && end ? sql`WHERE issued_at >= ${start} AND issued_at < ${end}`
        : end ? sql`WHERE issued_at < ${end}` : sql``
      return sql`
        SELECT COALESCE(SUM(sale_count), 0) AS count, COALESCE(SUM(total), 0) AS total,
          COALESCE(SUM(vat), 0) AS vat, COALESCE(SUM(credits), 0) AS credits
        FROM (
          SELECT 1 AS sale_count, total_minor AS total, vat_minor AS vat, 0 AS credits FROM invoices ${period}
          UNION ALL
          SELECT 0, -total_minor, -vat_minor, total_minor FROM invoice_credit_notes ${period}
        )
      `
    }
    const [allTime, today, month, year, { docs: monthInvoices }, notes] = await Promise.all([
      db.run(totalsInPeriod()),
      db.run(totalsInPeriod(range.start, range.end)),
      db.run(totalsInPeriod(monthStart, monthEnd)),
      db.run(totalsInPeriod(bounds.yearStart.toISOString(), bounds.nextYearStart.toISOString())),
      payload.find({
        collection: 'invoices', depth: 0, pagination: false, sort: ['-issuedAt', 'id'],
        where: { issuedAt: { greater_than_equal: monthStart, less_than: monthEnd } },
      }),
      findInvoiceCredits(payload, { issuedAt: { greater_than_equal: monthStart, less_than: monthEnd } }),
    ])
    const credited = salesWithCredits(await getCreditOriginals(payload, notes), notes)
      .filter(({ originalInvoiceId }) => originalInvoiceId)
    const metric = ({ rows: [row] }: typeof allTime): DashboardSalesPeriod => {
      const gross = salesMetric(Number(row.count), Number(row.total), Number(row.credits))
      return { ...gross, netMinor: gross.totalMinor - Number(row.vat) }
    }
    return {
      allTime: metric(allTime), today: metric(today), month: metric(month), year: metric(year),
      topServices: mostSoldProducts([...monthInvoices, ...credited]),
      market: market.profile, secondaryLanguage: market.secondaryLanguage,
      ...cashMetrics,
    }
  }
  return buildSalesDashboard(
    salesWithCredits(await getAllInvoices(), await findInvoiceCredits(payload)),
    now,
    market.profile,
    market.secondaryLanguage,
    cashMetrics,
  )
}

export async function getSalesThroughDate(selectedDate = new Date()): Promise<SalesPeriodMetric> {
  const [payload, settings] = await Promise.all([getPayload({ config }), getShopSettings()])
  const market = marketContextFromSettings(settings)
  const db = sqliteReportsDb(payload)
  if (db) {
    const { nextDayStart } = getPeriodBounds(market.profile, selectedDate)
    const { rows: [row] } = await db.run(sql`
      SELECT COALESCE(SUM(sale_count), 0) AS count, COALESCE(SUM(total), 0) AS total, COALESCE(SUM(credits), 0) AS credits
      FROM (
        SELECT 1 AS sale_count, total_minor AS total, 0 AS credits FROM invoices WHERE issued_at < ${nextDayStart.toISOString()}
        UNION ALL
        SELECT 0, -total_minor, total_minor FROM invoice_credit_notes WHERE issued_at < ${nextDayStart.toISOString()}
      )
    `)
    return salesMetric(Number(row.count), Number(row.total), Number(row.credits))
  }
  return buildSalesThroughDate(salesWithCredits(await getAllInvoices(), await findInvoiceCredits(payload)), selectedDate, market.profile)
}
