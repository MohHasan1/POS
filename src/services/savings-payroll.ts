import type { Where } from 'payload'

import { dateInputToISOString, shiftCalendarDate, todayDateInput } from '@/lib/calendar'
import { salesWithCredits } from '@/lib/credit-sales'
import type { MarketProfile } from '@/lib/market'
import { moneyRelationId } from '@/lib/money-accounts'
import type { GoalSource } from '@/lib/savings-goals'
import type { EmployeePayrollEntry, Invoice } from '@/payload-types'

import type { CashRequest } from './cash-postings'
import { findCreditsForInvoices } from './invoice-credit-balances'
import { payrollCommissionAmount } from './payroll'

export function salaryMonthEnd(month: string) {
  const nextMonth = shiftCalendarDate(`${month}-28`, 4).slice(0, 7)
  return shiftCalendarDate(`${nextMonth}-01`, -1)
}

export async function loadSavingsPayroll(req: CashRequest, market: MarketProfile, now: Date, employeeIds?: string[]) {
  const { payload } = req
  const nowIso = now.toISOString()
  const employeeFilter: Where = employeeIds ? { employee: { in: employeeIds } } : { employee: { exists: true } }
  const [{ docs: employees }, { docs: entries }, { docs: overrides }] = await Promise.all([
    payload.find({
      collection: 'employees', req, depth: 0, pagination: false, sort: 'name',
      where: employeeIds ? { id: { in: employeeIds } } : undefined,
    }),
    payload.find({
      collection: 'employee-payroll-entries', req, depth: 0, pagination: false,
      where: { ...employeeFilter, entryDate: { less_than_equal: nowIso }, countryCode: { equals: market.countryCode } },
    }),
    payload.find({
      collection: 'employee-commission-overrides', req, depth: 0, pagination: false,
      where: employeeFilter,
    }),
  ])
  const invoices: Invoice[] = []
  for (let page = 1; ; page++) {
    const result = await payload.find({
      collection: 'invoices', req, depth: 0, limit: 250, page, sort: 'id',
      where: { ...employeeFilter, countryCode: { equals: market.countryCode }, issuedAt: { less_than_equal: nowIso } },
    })
    invoices.push(...result.docs)
    if (!result.hasNextPage) break
  }
  const notes = (await findCreditsForInvoices(payload, invoices.map(({ id }) => id), req))
    .filter(({ issuedAt }) => issuedAt <= nowIso)
  const issuedByInvoice = new Map(invoices.map(({ id, issuedAt }) => [id, issuedAt]))
  const overridesByItem = new Map(overrides.map((override) => [override.invoiceItemId, override]))
  const commissions = new Map<string, { at: string; amountMinor: number }[]>()
  for (const sale of salesWithCredits(invoices, notes)) {
    const employee = moneyRelationId(sale.employee)
    if (!employee) continue
    const amountMinor = sale.items.reduce((sum, item) => sum + (payrollCommissionAmount(item, overridesByItem) ?? 0), 0)
    if (!amountMinor) continue
    const at = (sale.originalInvoiceId && issuedByInvoice.get(sale.originalInvoiceId)) || sale.issuedAt
    const items = commissions.get(employee) ?? []
    items.push({ at, amountMinor })
    commissions.set(employee, items)
  }

  const entriesByEmployee = new Map<string, EmployeePayrollEntry[]>()
  for (const entry of entries) {
    const employee = moneyRelationId(entry.employee)
    if (!employee) continue
    const items = entriesByEmployee.get(employee) ?? []
    items.push(entry)
    entriesByEmployee.set(employee, items)
  }
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]))
  function read(id: string, month?: string | null): GoalSource | undefined {
    const employee = employeeById.get(id)
    if (!employee) return
    const dueOn = month ? salaryMonthEnd(month) : undefined
    const through = dueOn ? dateInputToISOString(shiftCalendarDate(dueOn, 1), market) : '\uffff'
    let balance = (commissions.get(id) ?? []).reduce((sum, item) => sum + (item.at < through ? item.amountMinor : 0), 0)
    let posted = false
    const payments = []
    for (const entry of entriesByEmployee.get(id) ?? []) {
      if (entry.entryType === 'payout') {
        balance -= entry.amountMinor
        payments.push({
          id: entry.id,
          amountMinor: entry.amountMinor,
          at: entry.createdAt > entry.entryDate ? entry.createdAt : entry.entryDate,
        })
      } else if (!month || (entry.salaryMonth && entry.salaryMonth <= month)) {
        balance += entry.amountMinor
        if (entry.salaryMonth === month) posted = true
      }
    }
    const estimate = !posted && month && employee.active && employee.compensationType === 'monthly'
      ? employee.monthlySalaryMinor ?? 0 : 0
    const unavailable = Boolean(month && !posted && estimate === 0 && balance <= 0)
    const query = new URLSearchParams({ employee: id, ...(month ? { mode: 'month', value: month } : {}) })
    return {
      amountMinor: Math.max(0, balance + estimate), estimated: estimate > 0, name: employee.name,
      dueOn, payments, unavailable, href: `/payroll?${query}`,
    }
  }
  return {
    read,
    choices: employees.flatMap((employee) => {
      const canForecast = employee.active && employee.compensationType === 'monthly' && Boolean(employee.monthlySalaryMinor)
      if (!canForecast && !read(employee.id)?.amountMinor) return []
      return [{
        id: employee.id, label: employee.name, canForecast,
        dueOn: canForecast ? salaryMonthEnd(todayDateInput(market, now).slice(0, 7)) : undefined,
      }]
    }),
  }
}
