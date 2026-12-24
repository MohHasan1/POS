import type { Where } from 'payload'

import { shiftCalendarDate, todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { expenseOccurrenceKey, recurringOccurrenceDates } from '@/lib/expense-recurrence'
import type { MarketProfile } from '@/lib/market'
import { moneyPersonHref, moneyRecordHref, moneyRelationId } from '@/lib/money-accounts'
import { loadMoneyAdditions } from './money-additions'
import type { GoalChoice, GoalLink, GoalSource, GoalSourceKind } from '@/lib/savings-goals'
import type { Expense, MoneyPayment } from '@/payload-types'

import type { CashRequest } from './cash-postings'
import { buildMoneyAccountViews } from './money'
import { loadSavingsPayroll } from './savings-payroll'

export type SourceContext = { req: CashRequest; market: MarketProfile; now: Date }

function laterDate(first: string, second: string) {
  return first >= second ? first : second
}

function expenseSource(expense: Expense, market: MarketProfile, now: Date): GoalSource {
  const paid = expense.paymentStatus === 'paid' && (expense.paidAt ?? expense.billDate) <= now.toISOString()
  return {
    name: expense.name, href: '/expenses', dueOn: toMarketDateInput(expense.billDate, market),
    amountMinor: paid ? 0 : expense.totalMinor, unavailable: expense.status !== 'confirmed',
    payments: paid ? [{ id: expense.id, at: laterDate(expense.updatedAt, expense.paidAt ?? expense.billDate), amountMinor: expense.totalMinor }] : [],
  }
}

async function loadSavingsPayables({ req, market, now }: SourceContext, scope?: Where) {
  const { payload } = req
  const nowIso = now.toISOString()
  const { docs: accounts } = await payload.find({
    collection: 'money-accounts', req, depth: 0, pagination: false, sort: ['personSnapshot.name', 'recordNumber'],
    where: { and: [
      { direction: { equals: 'weOwe' }, countryCode: { equals: market.countryCode }, recordDate: { less_than_equal: nowIso } },
      ...(scope ? [scope] : []),
    ] },
  })
  const payments: MoneyPayment[] = []
  for (let index = 0; index < accounts.length; index += 150) {
    const { docs } = await payload.find({
      collection: 'money-payments', req, depth: 0, pagination: false,
      where: {
        account: { in: accounts.slice(index, index + 150).map(({ id }) => id) },
        status: { equals: 'confirmed' }, paymentDate: { less_than_equal: nowIso },
      },
    })
    payments.push(...docs)
  }
  const additions = await loadMoneyAdditions(payload, accounts.map(({ id }) => id), req)
  return buildMoneyAccountViews(accounts, payments, now, [], additions.filter(({ entryDate }) => entryDate <= nowIso))
}

function payableSource(view: Awaited<ReturnType<typeof loadSavingsPayables>>[number], market: MarketProfile): GoalSource {
  const { account, remainingMinor, payments, derivedStatus } = view
  return {
    name: `${account.personSnapshot.name} · ${account.recordNumber}`,
    amountMinor: remainingMinor, unavailable: derivedStatus === 'voided',
    dueOn: account.dueDate ? toMarketDateInput(account.dueDate, market) : undefined,
    href: moneyRecordHref(account.id),
    payments: payments.map((payment) => ({
      id: payment.id, at: laterDate(payment.createdAt, payment.paymentDate), amountMinor: payment.amountMinor,
    })),
  }
}

function personSources(views: Awaited<ReturnType<typeof loadSavingsPayables>>, market: MarketProfile) {
  const people = new Map<string, GoalSource>()
  for (const view of views) {
    const { account } = view
    const id = moneyRelationId(account.person)
    if (!id || view.derivedStatus === 'voided') continue
    const source = payableSource(view, market)
    const person = people.get(id) ?? {
      name: account.personSnapshot.name, amountMinor: 0, href: moneyPersonHref(id, 'weOwe'), payments: [],
    }
    person.amountMinor += source.amountMinor
    person.payments?.push(...source.payments ?? [])
    if (source.amountMinor > 0 && source.dueOn && (!person.dueOn || source.dueOn < person.dueOn)) person.dueOn = source.dueOn
    people.set(id, person)
  }
  return people
}

export async function getGoalChoices(kind: Exclude<GoalSourceKind, 'custom'>, context: SourceContext): Promise<GoalChoice[]> {
  const { req, market, now } = context
  const { payload } = req
  if (kind === 'payroll') return (await loadSavingsPayroll(req, market, now)).choices
  if (kind === 'person' || kind === 'payable') {
    const accounts = await loadSavingsPayables(context, { status: { equals: 'confirmed' } })
    if (kind === 'person') return [...personSources(accounts, market)].flatMap(([id, source]) =>
      source.amountMinor > 0 ? [{ id, label: source.name, dueOn: source.dueOn }] : [])
    return accounts.flatMap((view) => {
      const source = payableSource(view, market)
      return source.amountMinor > 0 ? [{ id: view.account.id, label: source.name, dueOn: source.dueOn }] : []
    })
  }
  if (kind === 'expense') {
    const { docs } = await payload.find({
      collection: 'expenses', req, depth: 0, pagination: false, sort: ['billDate', 'name'],
      where: { countryCode: { equals: market.countryCode }, paymentStatus: { equals: 'unpaid' }, status: { equals: 'confirmed' } },
    })
    return docs.map((item) => ({ id: item.id, label: item.name, dueOn: toMarketDateInput(item.billDate, market) }))
  }
  const { docs } = await payload.find({
    collection: 'expense-templates', req, depth: 0, pagination: false, sort: 'name', where: { active: { equals: true } },
  })
  const today = todayDateInput(market, now)
  return docs.flatMap((template) => {
    const start = toMarketDateInput(template.startDate, market)
    const horizon = shiftCalendarDate(start > today ? start : today, 366)
    const dueOn = recurringOccurrenceDates(template, market, horizon).find((day) => day >= today)
    return dueOn ? [{ id: template.id, label: template.name, dueOn }] : []
  })
}

export async function loadGoalSources(links: GoalLink[], context: SourceContext) {
  const { req, market, now } = context
  const { payload } = req
  const ids = (kind: GoalSourceKind) => [...new Set(links.flatMap((link) =>
    link.sourceKind === kind && link.sourceId ? [link.sourceId] : []))]
  const expenseIds = ids('expense')
  const templateIds = ids('recurringBill')
  const payrollIds = ids('payroll')
  const personIds = ids('person')
  const payableIds = ids('payable')
  const occurrences = links.flatMap((link) => link.sourceKind === 'recurringBill' && link.sourceId && link.sourcePeriod
    ? [expenseOccurrenceKey(link.sourceId, link.sourcePeriod)] : [])
  const payableScope: Where[] = []
  if (personIds.length) payableScope.push({ person: { in: personIds } })
  if (payableIds.length) payableScope.push({ id: { in: payableIds } })
  const expenseScope: Where[] = []
  if (expenseIds.length) expenseScope.push({ id: { in: expenseIds } })
  if (occurrences.length) expenseScope.push({ occurrenceKey: { in: occurrences } })
  const [expenses, templates, accounts, payroll] = await Promise.all([
    expenseScope.length ? payload.find({
      collection: 'expenses', req, depth: 0, pagination: false,
      where: { countryCode: { equals: market.countryCode }, or: expenseScope },
    }).then(({ docs }) => docs) : [],
    templateIds.length ? payload.find({
      collection: 'expense-templates', req, depth: 0, pagination: false, where: { id: { in: templateIds } },
    }).then(({ docs }) => docs) : [],
    payableScope.length ? loadSavingsPayables(context, { or: payableScope }) : [],
    payrollIds.length ? loadSavingsPayroll(req, market, now, payrollIds) : undefined,
  ])
  const byExpense = new Map(expenses.map((expense) => [expense.id, expense]))
  const byOccurrence = new Map(expenses.map((expense) => [expense.occurrenceKey, expense]))
  const byTemplate = new Map(templates.map((template) => [template.id, template]))
  const byAccount = new Map(accounts.map((view) => [view.account.id, view]))
  const byPerson = personSources(accounts, market)

  function resolve({ sourceKind, sourceId, sourcePeriod }: GoalLink): GoalSource | undefined {
    if (!sourceId) return
    if (sourceKind === 'payroll') return payroll?.read(sourceId, sourcePeriod)
    if (sourceKind === 'person') return byPerson.get(sourceId)
    if (sourceKind === 'payable') {
      const account = byAccount.get(sourceId)
      return account && payableSource(account, market)
    }
    if (sourceKind === 'expense') {
      const expense = byExpense.get(sourceId)
      return expense && expenseSource(expense, market, now)
    }
    if (sourceKind === 'recurringBill' && sourcePeriod) {
      const recorded = byOccurrence.get(expenseOccurrenceKey(sourceId, sourcePeriod))
      if (recorded) return expenseSource(recorded, market, now)
      const template = byTemplate.get(sourceId)
      if (!template?.active || !recurringOccurrenceDates(template, market, sourcePeriod).includes(sourcePeriod)) return
      return { name: template.name, amountMinor: template.defaultTotalMinor, dueOn: sourcePeriod, estimated: true, href: '/expenses' }
    }
  }

  return {
    resolve,
    canonicalLink(link: GoalLink): GoalLink {
      if (link.sourceKind !== 'expense' || !link.sourceId) return link
      const expense = byExpense.get(link.sourceId)
      const sourceId = moneyRelationId(expense?.template)
      return sourceId && expense?.occurrenceKey
        ? { sourceKind: 'recurringBill', sourceId, sourcePeriod: expense.occurrenceKey.slice(-10) }
        : link
    },
    payablePerson(id: string) {
      return moneyRelationId(byAccount.get(id)?.account.person)
    },
  }
}
