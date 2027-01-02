import { addProfit, expenseFunding, saleFunding, type ProfitBySource } from '@/lib/profit-by-source'
import type { CashBalances } from '@/lib/cash'
import { affectsOperatingProfit, paymentFunding } from '@/lib/payment-funding'
import config from '@payload-config'
import { salesWithCredits, type CreditSale } from '@/lib/credit-sales'
import { soldStockQuantity } from '@/lib/stock'
import { getPayload } from 'payload'

import { dateInBusinessRange, resolveBusinessReportPeriod } from '@/lib/business-report-periods'
import type {
  BusinessReport,
  BusinessReportFilter,
  BusinessReportRange,
  BusinessReportSummary,
  BusinessTrendPoint,
  EmployeeBusinessMetric,
  ExpenseBusinessMetric,
  MissingCostLine,
  ProductBusinessMetric,
} from '@/lib/business-report-types'
import { toMarketDateInput } from '@/lib/calendar'
import type { CashProfitWindow } from '@/lib/cash-shifts'
import { marketLocale, type MarketProfile } from '@/lib/market'
import { summarizeMoneyLedger } from '@/services/money'
import type {
  Employee,
  EmployeeCommissionOverride,
  EmployeePayrollEntry,
  Expense,
  Invoice,
  InvoiceCostOverride,
  InvoiceCreditNote,
  InvoiceRefund,
  MoneyAccount,
  MoneyAddition,
  MoneyPayment,
  Product,
} from '@/payload-types'

import { findInvoiceCredits, findCreditsForInvoices, getRefundsForNotes } from './invoice-credit-balances'
import { findInvoiceReceiptPostings, totalInvoiceReceipts } from './invoice-receipt-postings'
import { getShopSettings, marketContextFromSettings } from './settings'

type ReportInvoice = Pick<Invoice, 'id' | 'invoiceNumber' | 'issuedAt' | 'employee' | 'employeeSnapshot' |
  'entrySource' | 'salesChannel' | 'totalMinor' | 'vatMinor' | 'cashAccount' | 'bankPending'> & {
  items: Array<Pick<Invoice['items'][number], 'id' | 'product' | 'descriptionEnglish' | 'descriptionArabic' |
    'descriptionBangla' | 'quantityMilliunits' | 'netMinor' | 'totalMinor' | 'cost' | 'commission' | 'stock'>>
}

type ReportData = {
  cashShift?: CashProfitWindow
  commissionOverrides: EmployeeCommissionOverride[]
  costOverrides: InvoiceCostOverride[]
  employees: Employee[]
  expenses: Expense[]
  invoices: CreditSale<ReportInvoice>[]
  creditNotes?: InvoiceCreditNote[]
  refunds?: InvoiceRefund[]
  receipts?: Map<string, CashBalances>
  moneyAccounts?: MoneyAccount[]
  moneyAdditions?: MoneyAddition[]
  moneyPayments?: MoneyPayment[]
  payrollEntries: EmployeePayrollEntry[]
  products?: Product[]
}

type CalculatedPeriod = {
  profitBySource: ProfitBySource
  employeeMetrics: EmployeeBusinessMetric[]
  expenseMetrics: ExpenseBusinessMetric[]
  missingCostLines: number
  productMetrics: ProductBusinessMetric[]
  summary: BusinessReportSummary
  trend: BusinessTrendPoint[]
}

type TrendGranularity = 'day' | 'hour' | 'month' | 'year'

function includesMonthlySalaries(granularity: TrendGranularity) {
  return granularity === 'month' || granularity === 'year'
}

function relationshipId(value: { id: string } | null | string | undefined): string | undefined {
  return typeof value === 'string' ? value : value?.id
}

function emptySummary(): BusinessReportSummary {
  return {
    averageInvoiceMinor: 0,
    averageInvoicesPerDay: 0,
    billPaidMinor: 0,
    billUnpaidMinor: 0,
    capitalExpenseMinor: 0,
    commissionEarnedMinor: 0,
    directCostMinor: 0,
    expenseMinor: 0,
    recordExpenseMinor: 0,
    fixedExpenseMinor: 0,
    grossProfitMinor: 0,
    grossSalesMinor: 0,
    invoiceCount: 0,
    moneyPaidMinor: 0,
    moneyReceivedMinor: 0,
    netSalesMinor: 0,
    operatingProfitMinor: 0,
    owedToUsMinor: 0,
    payrollPaidMinor: 0,
    profitBeforeOperatingExpensesMinor: 0,
    profitMarginBps: 0,
    salesContributionMinor: 0,
    salaryEarnedMinor: 0,
    totalCompensationMinor: 0,
    totalExpenseMinor: 0,
    variableExpenseMinor: 0,
    vatMinor: 0,
    weOweMinor: 0,
  }
}

function trendBucketFormatter(granularity: TrendGranularity, market: MarketProfile, displayLocale: string) {
  const labelOptions: Record<Exclude<TrendGranularity, 'year'>, Intl.DateTimeFormatOptions> = {
    hour: { hour: 'numeric' },
    day: { day: 'numeric', month: 'short' },
    month: { month: 'short', year: 'numeric' },
  }
  const label = granularity === 'year' ? undefined
    : new Intl.DateTimeFormat(displayLocale, { ...labelOptions[granularity], timeZone: market.timeZone })
  const hour = granularity === 'hour'
    ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: market.timeZone })
    : undefined

  return (value: string) => {
    const date = new Date(value)
    const dateInput = toMarketDateInput(date, market)
    const key = hour ? `${dateInput}T${hour.format(date)}`
      : dateInput.slice(0, granularity === 'year' ? 4 : granularity === 'month' ? 7 : 10)
    return { key, label: label?.format(date) ?? key }
  }
}

function trendGranularity(
  data: ReportData,
  filter: BusinessReportFilter,
  range: BusinessReportRange,
): TrendGranularity {
  if (filter.period === 'today' || filter.period === 'yesterday') return 'hour'
  if (filter.period === 'month' || filter.period === 'previousMonth') return 'day'
  if (filter.period === 'year' || filter.period === 'previousYear') return 'month'
  if (filter.period === 'all') {
    let first = Infinity
    let last = -Infinity
    function include(value: string) {
      const time = Date.parse(value)
      if (!Number.isFinite(time)) return
      first = Math.min(first, time)
      last = Math.max(last, time)
    }
    for (const { issuedAt } of data.invoices) include(issuedAt)
    for (const { entryDate } of data.payrollEntries) include(entryDate)
    for (const { billDate, recordType, status } of data.expenses) {
      if (status === 'confirmed' && recordType !== 'capital') include(billDate)
    }
    return last - first <= 730 * 86_400_000 ? 'month' : 'year'
  }
  const duration =
    range.start && range.end ? new Date(range.end).getTime() - new Date(range.start).getTime() : 0
  if (duration <= 2 * 86_400_000) return 'hour'
  if (duration <= 95 * 86_400_000) return 'day'
  if (duration <= 730 * 86_400_000) return 'month'
  return 'year'
}

function shiftEntryTime(
  shift: CashProfitWindow | undefined, source: string, date: string, createdAt: string, market: MarketProfile,
) {
  if (!shift) return date
  const posting = shift.postingTimes.get(source)
  if (posting) return posting
  // Unpaid bills have no posting. Use their entry time only on the original bill day.
  return createdAt && toMarketDateInput(createdAt, market) === toMarketDateInput(date, market) ? createdAt : date
}

function calculatePeriod(
  data: ReportData,
  range: BusinessReportRange,
  market: MarketProfile,
  granularity: TrendGranularity,
  now: Date,
  employeeFilter?: string,
  displayLocale = market.locale,
): CalculatedPeriod {
  const summary = emptySummary()
  const profitBySource = { cashMinor: 0, bankMinor: 0, otherMinor: 0 }
  const activityRange = data.cashShift?.range ?? range
  // Both shifts use the day's final payment split, including later receipts for a morning invoice.
  const cutoff = range.end && range.end < now.toISOString() ? range.end : now.toISOString()
  const funding = saleFunding(data.invoices, data.moneyAccounts ?? [], data.moneyPayments ?? [],
    data.creditNotes ?? [], data.receipts ?? new Map(), cutoff)
  const linkedPayments = new Set(data.expenses.filter(({ status }) => status === 'confirmed')
    .map(({ cashPayment }) => relationshipId(cashPayment)))
  const commissionByItem = new Map(
    data.commissionOverrides.map((override) => [
      override.invoiceItemId,
      override.correctedAmountMinor,
    ]),
  )
  const costByItem = new Map(
    data.costOverrides.map((override) => [override.invoiceItemId, override]),
  )
  const employeeNames = new Map(data.employees.map((employee) => [employee.id, employee.name]))
  const productCosts = new Map(
    (data.products || []).map((product) => [product.id, product.unitCostMinor ?? 0]),
  )
  const employeeMetrics = new Map<string, EmployeeBusinessMetric>()
  const productMetrics = new Map<string, ProductBusinessMetric>()
  const expenseMetrics = new Map<string, ExpenseBusinessMetric>()
  const trend = new Map<string, BusinessTrendPoint>()
  let missingCostLines = 0
  let firstInvoiceTime = Number.POSITIVE_INFINITY

  const ensureEmployee = (employeeId?: string, fallbackName?: string) => {
    const key = employeeId || '__unassigned__'
    const existing = employeeMetrics.get(key)
    if (existing) return existing
    const created: EmployeeBusinessMetric = {
      commissionMinor: 0,
      compensationMinor: 0,
      contributionMinor: 0,
      directCostMinor: 0,
      employeeId,
      employeeName:
        fallbackName || (employeeId ? employeeNames.get(employeeId) : undefined) || 'Unassigned',
      invoiceCount: 0,
      outstandingMinor: 0,
      paidMinor: 0,
      salesContributionMinor: 0,
      salaryMinor: 0,
      salesMinor: 0,
    }
    employeeMetrics.set(key, created)
    return created
  }

  const trendBucket = trendBucketFormatter(granularity, market, displayLocale)
  const ensureTrend = (date: string) => {
    const bucket = trendBucket(date)
    const existing = trend.get(bucket.key)
    if (existing) return existing
    const created: BusinessTrendPoint = {
      directCostMinor: 0,
      expenseMinor: 0,
      grossSalesMinor: 0,
      key: bucket.key,
      label: bucket.label,
      netSalesMinor: 0,
      operatingProfitMinor: 0,
      payrollMinor: 0,
      salesContributionMinor: 0,
    }
    trend.set(bucket.key, created)
    return created
  }

  for (const invoice of data.invoices) {
    const employeeId = relationshipId(invoice.employee)
    if (employeeFilter && employeeId !== employeeFilter) continue
    if (!dateInBusinessRange(invoice.issuedAt, activityRange)) continue
    if (!range.start) firstInvoiceTime = Math.min(firstInvoiceTime, Date.parse(invoice.issuedAt))
    if (invoice.originalInvoiceId) summary.creditsMinor = (summary.creditsMinor ?? 0) - invoice.totalMinor
    else summary.invoiceCount += 1
    summary.grossSalesMinor += invoice.totalMinor
    summary.vatMinor += invoice.vatMinor
    const employee = ensureEmployee(employeeId, invoice.employeeSnapshot?.name || undefined)
    if (!invoice.originalInvoiceId) employee.invoiceCount += 1
    const invoiceTrend = ensureTrend(invoice.issuedAt)
    invoiceTrend.grossSalesMinor += invoice.totalMinor
    let contribution = 0

    for (const item of invoice.items) {
      summary.netSalesMinor += item.netMinor
      employee.salesMinor += item.netMinor
      invoiceTrend.netSalesMinor += item.netMinor
      invoiceTrend.salesContributionMinor += item.netMinor
      const itemId = item.id
      const productId = relationshipId(item.product)
      const override = itemId ? costByItem.get(itemId) : undefined
      const currentProductUnitCost = productId && item.cost?.source !== 'missing' ? productCosts.get(productId) : undefined
      const currentProductTotalCost =
        currentProductUnitCost === undefined
          ? undefined
          : Math.round((currentProductUnitCost * item.quantityMilliunits) / 1_000)
      const totalCost =
        override?.totalCostMinor ?? item.cost?.totalCostMinor ?? currentProductTotalCost
      const knownCost = totalCost !== undefined && totalCost !== null
      if (knownCost) {
        summary.directCostMinor += totalCost
        employee.directCostMinor += totalCost
        invoiceTrend.directCostMinor += totalCost
        invoiceTrend.salesContributionMinor -= totalCost
      } else {
        missingCostLines += 1
      }
      const commission =
        (itemId ? commissionByItem.get(itemId) : undefined) ?? item.commission?.amountMinor ?? 0
      contribution += item.netMinor - (totalCost ?? 0) - commission
      summary.commissionEarnedMinor += commission
      employee.commissionMinor += commission
      invoiceTrend.payrollMinor += commission
      invoiceTrend.salesContributionMinor -= commission
      const productKey =
        productId || `${item.descriptionEnglish}\u0000${item.descriptionArabic || ''}`
      const product = productMetrics.get(productKey) || {
        commissionMinor: 0,
        contributionMinor: 0,
        directCostMinor: 0,
        grossProfitMinor: 0,
        knownCostRevenueMinor: 0,
        missingCostLines: 0,
        nameArabic: item.descriptionArabic || undefined,
        nameBangla: item.descriptionBangla || undefined,
        nameEnglish: item.descriptionEnglish,
        netRevenueMinor: 0,
        productId,
        quantityMilliunits: 0,
      }
      product.quantityMilliunits += soldStockQuantity(item)
      product.netRevenueMinor += item.netMinor
      product.directCostMinor += knownCost ? totalCost : 0
      product.knownCostRevenueMinor += knownCost && !invoice.originalInvoiceId ? item.netMinor : 0
      product.commissionMinor += commission
      product.missingCostLines += knownCost ? 0 : 1
      productMetrics.set(productKey, product)
    }
    addProfit(profitBySource, contribution, funding.get(invoice.originalInvoiceId ?? invoice.id))
  }

  // A shift includes commissions from its own sales. Monthly salaries belong to the full period.
  for (const entry of data.cashShift ? [] : data.payrollEntries) {
    const employeeId = relationshipId(entry.employee)
    if (!employeeId || (employeeFilter && employeeId !== employeeFilter)) continue
    if (!dateInBusinessRange(entry.entryDate, range)) continue
    const employee = ensureEmployee(employeeId, entry.employeeSnapshot.name)
    if (entry.entryType === 'monthlySalary') {
      summary.salaryEarnedMinor += entry.amountMinor
      employee.salaryMinor += entry.amountMinor
      if (includesMonthlySalaries(granularity)) {
        ensureTrend(entry.entryDate).payrollMinor += entry.amountMinor
      }
    } else {
      summary.payrollPaidMinor += entry.amountMinor
      employee.paidMinor += entry.amountMinor
    }
  }

  for (const expense of data.expenses) {
    if (expense.status !== 'confirmed' || !dateInBusinessRange(expense.billDate, range)) continue
    if (expense.stockPurchase || (expense.recordType !== 'capital' && !affectsOperatingProfit(expense))) continue
    const paymentId = relationshipId(expense.cashPayment)
    const source = paymentId ? 'payment:' + paymentId : 'expense:' + expense.id
    const entryTime = shiftEntryTime(data.cashShift, source, expense.billDate, expense.createdAt, market)
    if (!dateInBusinessRange(entryTime, activityRange)) continue
    const categoryName = expense.categorySnapshot.name
    const metric = expenseMetrics.get(categoryName) || {
      capitalMinor: 0,
      categoryName,
      fixedMinor: 0,
      netMinor: 0,
      paidTotalMinor: 0,
      unpaidTotalMinor: 0,
      variableMinor: 0,
    }
    metric.netMinor += expense.netMinor
    if (expense.recordType === 'capital') {
      summary.capitalExpenseMinor += expense.netMinor
      metric.capitalMinor += expense.netMinor
    } else {
      if (expense.paymentStatus === 'paid') summary.billPaidMinor += expense.totalMinor
      else summary.billUnpaidMinor += expense.totalMinor
      summary.expenseMinor += expense.netMinor
      addProfit(profitBySource, -expense.netMinor, expenseFunding(expense, cutoff))
      if (expense.recordType === 'fixed') {
        summary.fixedExpenseMinor += expense.netMinor
        metric.fixedMinor += expense.netMinor
      } else {
        summary.variableExpenseMinor += expense.netMinor
        metric.variableMinor += expense.netMinor
      }
      ensureTrend(entryTime).expenseMinor += expense.netMinor
    }
    if (expense.paymentStatus === 'paid') metric.paidTotalMinor += expense.totalMinor
    else metric.unpaidTotalMinor += expense.totalMinor
    expenseMetrics.set(categoryName, metric)
  }

  for (const payment of data.moneyPayments ?? []) {
    if (payment.direction !== 'weOwe' || payment.status !== 'confirmed' || payment.excludeFromCash ||
        !payment.affectsProfit || !payment.profitExpenseMinor || linkedPayments.has(payment.id) ||
        !dateInBusinessRange(payment.paymentDate, range) || payment.paymentDate >= cutoff) continue
    const entryTime = shiftEntryTime(data.cashShift, 'payment:' + payment.id, payment.paymentDate, payment.createdAt, market)
    if (!dateInBusinessRange(entryTime, activityRange)) continue
    const amount = payment.profitExpenseMinor
    summary.recordExpenseMinor += amount
    summary.expenseMinor += amount
    summary.variableExpenseMinor += amount
    ensureTrend(entryTime).expenseMinor += amount
    const source = paymentFunding(payment.amountMinor, payment.paymentMethod, payment.registerMinor)
    addProfit(profitBySource, -amount, { cashMinor: source.register, bankMinor: source.bank, totalMinor: payment.amountMinor })
  }
  const allTimeOutstanding = new Map<string, number>()
  for (const entry of data.payrollEntries) {
    const employeeId = relationshipId(entry.employee)
    if (!employeeId) continue
    const direction = entry.entryType === 'monthlySalary' ? 1 : -1
    allTimeOutstanding.set(
      employeeId,
      (allTimeOutstanding.get(employeeId) || 0) + direction * entry.amountMinor,
    )
  }
  for (const invoice of data.invoices) {
    const employeeId = relationshipId(invoice.employee)
    if (!employeeId) continue
    for (const item of invoice.items) {
      const amount =
        (item.id ? commissionByItem.get(item.id) : undefined) ?? item.commission?.amountMinor ?? 0
      allTimeOutstanding.set(employeeId, (allTimeOutstanding.get(employeeId) || 0) + amount)
    }
  }

  for (const employee of employeeMetrics.values()) {
    employee.salesContributionMinor =
      employee.salesMinor - employee.directCostMinor - employee.commissionMinor
    employee.compensationMinor = employee.salaryMinor + employee.commissionMinor
    employee.contributionMinor =
      employee.salesMinor - employee.directCostMinor - employee.compensationMinor
    employee.outstandingMinor = employee.employeeId
      ? allTimeOutstanding.get(employee.employeeId) || 0
      : 0
  }
  for (const product of productMetrics.values()) {
    product.grossProfitMinor = product.netRevenueMinor - product.directCostMinor
    product.contributionMinor = product.grossProfitMinor - product.commissionMinor
  }
  for (const point of trend.values()) {
    point.operatingProfitMinor =
      point.netSalesMinor - point.directCostMinor - point.payrollMinor - point.expenseMinor
  }

  summary.totalCompensationMinor = summary.salaryEarnedMinor + summary.commissionEarnedMinor
  summary.grossProfitMinor = summary.netSalesMinor - summary.directCostMinor
  summary.salesContributionMinor = summary.grossProfitMinor - summary.commissionEarnedMinor
  summary.averageInvoiceMinor = summary.invoiceCount
    ? Math.round((summary.grossSalesMinor + (summary.creditsMinor ?? 0)) / summary.invoiceCount)
    : 0
  const startTime = range.start ? Date.parse(range.start) : firstInvoiceTime
  const lastTime = range.end ? Math.min(Date.parse(range.end) - 1, now.getTime()) : now.getTime()
  if (summary.invoiceCount > 0 && startTime <= lastTime) {
    const firstDay = toMarketDateInput(new Date(startTime), market)
    const lastDay = toMarketDateInput(new Date(lastTime), market)
    const days = (Date.parse(lastDay) - Date.parse(firstDay)) / 86_400_000 + 1
    summary.averageInvoicesPerDay = summary.invoiceCount / days
  }
  summary.profitBeforeOperatingExpensesMinor =
    summary.grossProfitMinor - summary.totalCompensationMinor
  summary.operatingProfitMinor = summary.profitBeforeOperatingExpensesMinor - summary.expenseMinor
  summary.totalExpenseMinor = summary.expenseMinor + summary.capitalExpenseMinor
  const moneyAccounts = data.moneyAccounts ?? []
  const moneyPayments = data.moneyPayments ?? []
  const moneyToReceive = summarizeMoneyLedger(moneyAccounts, moneyPayments, 'owedToUs', range, now, data.creditNotes, [], data.moneyAdditions)
  summary.moneyReceivedMinor = moneyToReceive.paidMinor
  summary.owedToUsMinor = moneyToReceive.remainingMinor
  const moneyToPay = summarizeMoneyLedger(moneyAccounts, moneyPayments, 'weOwe', range, now, data.creditNotes, data.refunds, data.moneyAdditions)
  summary.weOweMinor = moneyToPay.remainingMinor
  summary.moneyPaidMinor = moneyToPay.paidMinor
  summary.profitMarginBps = summary.netSalesMinor > 0
    ? Math.round((summary.operatingProfitMinor * 10_000) / summary.netSalesMinor)
    : 0

  return {
    profitBySource,
    employeeMetrics: [...employeeMetrics.values()].sort(
      (a, b) => b.salesMinor - a.salesMinor || a.employeeName.localeCompare(b.employeeName),
    ),
    expenseMetrics: [...expenseMetrics.values()].sort(
      (a, b) => b.netMinor - a.netMinor || a.categoryName.localeCompare(b.categoryName),
    ),
    missingCostLines,
    productMetrics: [...productMetrics.values()].sort(
      (a, b) => b.netRevenueMinor - a.netRevenueMinor || a.nameEnglish.localeCompare(b.nameEnglish),
    ),
    summary,
    trend: [...trend.values()].sort((a, b) => a.key.localeCompare(b.key)),
  }
}

function salaryMonthsInRange(
  range: BusinessReportRange,
  market: MarketProfile,
  now: Date,
  employeeCreatedAt: string,
): string[] {
  const endTime = range.end
    ? Math.min(new Date(range.end).getTime() - 1, now.getTime())
    : now.getTime()
  const endMonth = toMarketDateInput(new Date(endTime), market).slice(0, 7)
  const rangeStartMonth = range.start
    ? toMarketDateInput(range.start, market).slice(0, 7)
    : undefined
  const createdMonth = toMarketDateInput(employeeCreatedAt, market).slice(0, 7)
  const startMonth =
    rangeStartMonth && rangeStartMonth > createdMonth ? rangeStartMonth : createdMonth
  const values: string[] = []
  let [year, month] = startMonth.split('-').map(Number)
  while (`${year}-${String(month).padStart(2, '0')}` <= endMonth) {
    values.push(`${year}-${String(month).padStart(2, '0')}`)
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }
  return values
}

function unconfirmedSalaryCount(
  data: ReportData,
  range: BusinessReportRange,
  market: MarketProfile,
  now: Date,
  employeeFilter?: string,
): number {
  const posted = new Set(
    data.payrollEntries.flatMap((entry) => {
      const employeeId = relationshipId(entry.employee)
      return entry.entryType === 'monthlySalary' && employeeId && entry.salaryMonth
        ? [`${employeeId}:${entry.salaryMonth}`]
        : []
    }),
  )
  let count = 0
  for (const employee of data.employees) {
    if (!employee.active || employee.compensationType !== 'monthly') continue
    if (employeeFilter && employee.id !== employeeFilter) continue
    for (const month of salaryMonthsInRange(range, market, now, employee.createdAt)) {
      if (!posted.has(`${employee.id}:${month}`)) count += 1
    }
  }
  return count
}

function salesInRange(data: ReportData, range: BusinessReportRange): BusinessReport['sales'] {
  const employeeNames = new Map(data.employees.map((employee) => [employee.id, employee.name]))
  return data.invoices
    .filter(({ issuedAt }) => dateInBusinessRange(issuedAt, range))
    .map((invoice) => {
      const employeeId = relationshipId(invoice.employee)
      return {
        employeeName:
          invoice.employeeSnapshot?.name ||
          (employeeId ? employeeNames.get(employeeId) : undefined) ||
          undefined,
        entrySource: invoice.entrySource || 'live',
        originalInvoiceId: invoice.originalInvoiceId,
        invoiceId: invoice.id || invoice.invoiceNumber || '',
        invoiceNumber: invoice.invoiceNumber || invoice.id || '',
        issuedAt: invoice.issuedAt,
        items: invoice.items.map((item) => ({
          nameArabic: item.descriptionArabic || undefined,
          nameBangla: item.descriptionBangla || undefined,
          nameEnglish: item.descriptionEnglish,
          quantityMilliunits: item.quantityMilliunits,
          totalMinor: item.totalMinor ?? item.netMinor,
        })),
        netMinor: invoice.items.reduce((total, item) => total + item.netMinor, 0),
        salesChannel: invoice.salesChannel || 'checkout',
        totalMinor: invoice.totalMinor,
        vatMinor: invoice.vatMinor,
      }
    })
    .sort(
      (a, b) =>
        a.issuedAt.localeCompare(b.issuedAt) || a.invoiceNumber.localeCompare(b.invoiceNumber),
    )
}

export function buildBusinessReport(
  data: ReportData,
  filter: BusinessReportFilter,
  market: MarketProfile,
  secondaryLanguage: BusinessReport['secondaryLanguage'],
  now = new Date(),
  displayLocale = market.locale,
  businessName = 'QuickPOS',
  includeSales = true,
): BusinessReport {
  if (data.creditNotes?.length) {
    data = { ...data, invoices: salesWithCredits(data.invoices, data.creditNotes.filter(({ issuedAt }) => issuedAt <= now.toISOString()), data.costOverrides) }
  }
  const ranges = resolveBusinessReportPeriod(filter, market, now)
  const granularity = trendGranularity(data, filter, ranges.selected)
  const selected = calculatePeriod(
    data,
    ranges.selected,
    market,
    granularity,
    now,
    undefined,
    displayLocale,
  )
  const detail = filter.employeeId
    ? calculatePeriod(data, ranges.selected, market, granularity, now, filter.employeeId, displayLocale)
    : selected
  const knownRevenue = selected.productMetrics.reduce(
    (total, product) => total + product.knownCostRevenueMinor,
    0,
  )
  const comparison = !data.cashShift && ranges.comparison
    ? calculatePeriod(data, ranges.comparison, market, granularity, now, undefined, displayLocale)
    : undefined
  const isDaily = !!data.cashShift || filter.period === 'today' || filter.period === 'yesterday'
  const employeeMetrics = isDaily
    ? detail.employeeMetrics.filter(
        ({ commissionMinor, invoiceCount, salesMinor }) =>
          invoiceCount > 0 || salesMinor !== 0 || commissionMinor !== 0,
      )
    : detail.employeeMetrics
  const trend = isDaily
    ? selected.trend.filter(
        ({ grossSalesMinor, netSalesMinor }) => grossSalesMinor !== 0 || netSalesMinor !== 0,
      )
    : selected.trend
  const annualReport = filter.period === 'year' || filter.period === 'previousYear'
  const profitAfterCapital = selected.summary.operatingProfitMinor - selected.summary.capitalExpenseMinor
  return {
    businessName,
    capitalRecovery: annualReport
      ? {
          profitAboveBreakEvenMinor: Math.max(0, profitAfterCapital),
          profitNeededMinor: Math.max(0, -profitAfterCapital),
        }
      : undefined,
    comparison: comparison ? { range: ranges.comparison!, summary: comparison.summary } : undefined,
    employeeMetrics,
    expenseMetrics: selected.expenseMetrics,
    filter,
    generatedAt: now.toISOString(),
    market,
    profitBySource: {
      ...selected.profitBySource,
      otherMinor: selected.profitBySource.otherMinor - (isDaily ? 0 : selected.summary.salaryEarnedMinor),
    },
    productMetrics: detail.productMetrics,
    range: ranges.selected,
    sales: includeSales ? salesInRange(data, data.cashShift?.range ?? ranges.selected) : [],
    secondaryLanguage,
    summary: selected.summary,
    trend,
    trendIncludesMonthlySalaries: includesMonthlySalaries(granularity),
    warnings: {
      costCoverageBps: knownRevenue || selected.summary.netSalesMinor > 0
        ? Math.min(10_000, Math.round((knownRevenue * 10_000) / Math.max(selected.summary.netSalesMinor, knownRevenue)))
        : 10_000,
      missingCostLines: selected.missingCostLines,
      unconfirmedSalaryCount: data.cashShift ? 0 : unconfirmedSalaryCount(data, ranges.selected, market, now),
    },
  }
}

async function allInvoices(now = new Date()): Promise<ReportInvoice[]> {
  const payload = await getPayload({ config })
  const values: ReportInvoice[] = []
  const limit = 500
  const cutoff = now.toISOString()
  let afterId: string | undefined
  for (;;) {
    const { docs } = await payload.find({
      collection: 'invoices',
      depth: 0,
      limit,
      pagination: false,
      sort: 'id',
      where: {
        createdAt: { less_than_equal: cutoff },
        ...(afterId !== undefined && { id: { greater_than: afterId } }),
      },
      select: {
        invoiceNumber: true, issuedAt: true, employee: true, employeeSnapshot: true, entrySource: true,
        salesChannel: true, totalMinor: true, vatMinor: true, cashAccount: true, bankPending: true,
        items: {
          product: true, descriptionEnglish: true, descriptionArabic: true, descriptionBangla: true,
          quantityMilliunits: true, netMinor: true, totalMinor: true,
          cost: { totalCostMinor: true, source: true }, commission: { amountMinor: true }, stock: { pieces: true, piecesPerUnit: true },
        },
      },
    })
    values.push(...docs)
    if (docs.length < limit) return values.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt) || a.id.localeCompare(b.id))
    afterId = docs[docs.length - 1].id
  }
}

export async function getBusinessReport(
  filter: BusinessReportFilter,
  interfaceLocale: 'bn' | 'en' = 'en',
  includeSales = false,
  asOf?: Date,
  cashShift?: CashProfitWindow,
): Promise<BusinessReport> {
  const now = asOf ?? new Date()
  const payload = await getPayload({ config })
  const [
    invoices,
    payroll,
    commissionOverrides,
    costOverrides,
    expenses,
    employees,
    products,
    moneyAccounts,
    moneyAdditions,
    moneyPayments,
    creditNotes,
    settings,
  ] = await Promise.all([
    allInvoices(now),
    payload.find({ collection: 'employee-payroll-entries', depth: 0, pagination: false }),
    payload.find({ collection: 'employee-commission-overrides', depth: 0, pagination: false }),
    payload.find({ collection: 'invoice-cost-overrides', depth: 0, pagination: false }),
    payload.find({ collection: 'expenses', depth: 0, pagination: false }),
    payload.find({ collection: 'employees', depth: 0, pagination: false }),
    payload.find({ collection: 'products', depth: 0, pagination: false }),
    payload.find({ collection: 'money-accounts', depth: 0, pagination: false }),
    payload.find({ collection: 'money-additions', depth: 0, pagination: false }),
    payload.find({ collection: 'money-payments', depth: 0, pagination: false }),
    findInvoiceCredits(payload),
    getShopSettings(),
  ])
  const market = marketContextFromSettings(settings)
  const receiptRows = await findInvoiceReceiptPostings(payload, invoices.map(({ id }) => id))
  const cutoff = resolveBusinessReportPeriod(filter, market.profile, now).selected.end ?? now.toISOString()
  const receipts = new Map([...receiptRows].map(([id, rows]) => [
    id, totalInvoiceReceipts(rows.filter((row) => row.effectiveAt < cutoff && row.effectiveAt <= now.toISOString())),
  ]))
  return buildBusinessReport(
    {
      cashShift,
      commissionOverrides: commissionOverrides.docs,
      creditNotes,
      refunds: await getRefundsForNotes(payload, creditNotes.filter(({ refundDueMinor }) => refundDueMinor > 0).map(({ id }) => id)),
      costOverrides: costOverrides.docs,
      employees: employees.docs,
      expenses: expenses.docs,
      invoices,
      receipts,
      moneyAccounts: moneyAccounts.docs,
      moneyAdditions: moneyAdditions.docs,
      moneyPayments: moneyPayments.docs,
      payrollEntries: payroll.docs,
      products: products.docs,
    },
    filter,
    market.profile,
    market.secondaryLanguage,
    now,
    marketLocale(market.profile, interfaceLocale),
    settings.sellerNameEnglish || 'QuickPOS',
    includeSales,
  )
}

export async function getMissingCostLines(): Promise<MissingCostLine[]> {
  const payload = await getPayload({ config })
  const [invoices, overrides, products] = await Promise.all([
    allInvoices(),
    payload.find({ collection: 'invoice-cost-overrides', pagination: false }),
    payload.find({ collection: 'products', depth: 0, pagination: false }),
  ])
  const overridden = new Set(overrides.docs.map(({ invoiceItemId }) => invoiceItemId))
  const currentProducts = new Set(products.docs.map(({ id }) => id))
  return invoices.flatMap((invoice) =>
    invoice.items.flatMap((item) => {
      const hasSavedCost =
        item.cost?.totalCostMinor !== undefined && item.cost.totalCostMinor !== null
      const productId = relationshipId(item.product)
      const hasCurrentProductCost = productId && item.cost?.source !== 'missing' ? currentProducts.has(productId) : false
      if (!item.id || hasSavedCost || hasCurrentProductCost || overridden.has(item.id)) return []
      return [
        {
          invoiceId: invoice.id,
          invoiceItemId: item.id,
          invoiceNumber: invoice.invoiceNumber,
          issuedAt: invoice.issuedAt,
          nameEnglish: item.descriptionEnglish,
          productId,
          quantityMilliunits: item.quantityMilliunits,
        },
      ]
    }),
  )
}

export async function upsertInvoiceCostOverride(input: {
  invoiceId: string
  invoiceItemId: string
  note?: string
  unitCostMinor: number
}): Promise<InvoiceCostOverride> {
  if (!Number.isSafeInteger(input.unitCostMinor) || input.unitCostMinor < 0) {
    throw new Error('Enter a valid unit cost.')
  }
  const payload = await getPayload({ config })
  const invoice = await payload.findByID({ collection: 'invoices', id: input.invoiceId, depth: 0 })
  if ((await findCreditsForInvoices(payload, [invoice.id])).some(({ items }) => items.some(({ invoiceItemId }) => invoiceItemId === input.invoiceItemId))) {
    throw new Error('This invoice line has an issued credit note. Its recorded cost is locked.')
  }
  const item = invoice.items.find(({ id }) => id === input.invoiceItemId)
  if (!item) throw new Error('The invoice line could not be found.')
  const existing = await payload.find({
    collection: 'invoice-cost-overrides',
    limit: 1,
    where: { invoiceItemId: { equals: input.invoiceItemId } },
  })
  const data = {
    invoice: invoice.id,
    invoiceItemId: input.invoiceItemId,
    fromPurchaseCorrection: false,
    note: input.note?.trim() || undefined,
    product: relationshipId(item.product),
    totalCostMinor: Math.round((input.unitCostMinor * item.quantityMilliunits) / 1_000),
    unitCostMinor: input.unitCostMinor,
  }
  return existing.docs[0]
    ? payload.update({ collection: 'invoice-cost-overrides', id: existing.docs[0].id, data })
    : payload.create({ collection: 'invoice-cost-overrides', data })
}
