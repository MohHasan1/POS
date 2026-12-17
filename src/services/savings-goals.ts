import config from '@payload-config'
import { getPayload, type Where } from 'payload'
import { z } from 'zod'

import { todayDateInput } from '@/lib/calendar'
import { moneyRelationId } from '@/lib/money-accounts'
import {
  allocateSavingsSuggestions, getGoalProgress, goalSourceKey, savingsAmountToCover, savingsDailyFunds,
  type GoalLink, type GoalSource, type GoalSourceKind, type SavingsDashboard,
} from '@/lib/savings-goals'
import type { SavingsEntry, SavingsGoal } from '@/payload-types'

import type { CashRequest } from './cash-postings'
import { getTodayCashActivity } from './cash-today-activity'
import { getGoalChoices, loadGoalSources, type SourceContext } from './savings-goal-sources'
import { getShopSettings, marketContextFromSettings } from './settings'

const periodSchema = z.object({ startsOn: z.iso.date(), dueOn: z.iso.date() })
const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const idLink = z.object({ sourceId: z.uuid() })
const amountSchema = z.number().int().positive()
const linkSchema = z.discriminatedUnion('sourceKind', [
  z.object({ sourceKind: z.literal('expense'), ...idLink.shape }),
  z.object({ sourceKind: z.literal('recurringBill'), ...idLink.shape, sourcePeriod: z.iso.date() }),
  z.object({ sourceKind: z.literal('payroll'), ...idLink.shape, sourcePeriod: monthSchema.optional() }),
  z.object({ sourceKind: z.literal('payable'), ...idLink.shape }),
  z.object({ sourceKind: z.literal('person'), ...idLink.shape }),
])
const customSchema = z.object({
  sourceKind: z.literal('custom'), name: z.string().trim().min(1).max(160), targetMinor: amountSchema,
})
const priorSavingsSchema = z.object({ requestId: z.uuid(), savedAlreadyMinor: z.number().int().nonnegative().optional() })
const createSchema = periodSchema.and(priorSavingsSchema)
  .and(z.union([customSchema, linkSchema.and(z.object({ targetMinor: amountSchema.nullish() }))]))
const editSchema = periodSchema.extend({
  ...priorSavingsSchema.shape, id: z.uuid(), name: z.string().trim().min(1).max(160), targetMinor: amountSchema.nullish(),
})
const adjustmentSchema = z.object({
  goalId: z.uuid(), requestId: z.uuid(), businessDate: z.iso.date(),
  deltaMinor: z.number().int().refine((amount) => amount !== 0),
  note: z.string().trim().max(500).optional(),
  aboveBudgetConfirmed: z.boolean().optional(),
})

export type CreateSavingsGoalInput = z.input<typeof createSchema>
export type EditSavingsGoalInput = z.input<typeof editSchema>
export type SavingsAdjustmentInput = z.input<typeof adjustmentSchema>
type ErrorCode = 'invalidGoal' | 'invalidDates' | 'invalidAmount' | 'invalidSource' | 'duplicateSource'
  | 'goalUnavailable' | 'aboveBudget' | 'dayChanged' | 'setupRequired' | 'unavailable'

export class SavingsError extends Error {
  constructor(readonly code: ErrorCode) { super(code) }
}

async function savingsContext(now: Date, req?: CashRequest): Promise<SourceContext> {
  const request = req ?? { payload: await getPayload({ config }) }
  const { configured, profile } = marketContextFromSettings(await getShopSettings(request))
  if (!configured) throw new SavingsError('setupRequired')
  return { req: request, market: profile, now }
}

async function withSavingsTransaction<T>(now: Date, work: (context: SourceContext) => Promise<T>): Promise<T> {
  const payload = await getPayload({ config })
  const transactionID = await payload.db.beginTransaction()
  if (transactionID == null) throw new SavingsError('unavailable')
  try {
    const result = await work(await savingsContext(now, { payload, transactionID }))
    await payload.db.commitTransaction(transactionID)
    return result
  } catch (error) {
    await payload.db.rollbackTransaction(transactionID).catch(() => undefined)
    throw error
  }
}

function listGoals({ req, market }: SourceContext, where?: Where) {
  return req.payload.find({
    collection: 'savings-goals', req, depth: 0, pagination: false, sort: ['dueOn', 'id'],
    where: { countryCode: { equals: market.countryCode }, ...where },
  }).then(({ docs }) => docs)
}

function goalById(id: string, context: SourceContext) {
  return listGoals(context, { id: { equals: id } }).then((goals) => {
    if (!goals[0]) throw new SavingsError('goalUnavailable')
    return goals[0]
  })
}

async function findEntries(goals: SavingsGoal[], req: CashRequest) {
  const results = new Map<string, SavingsEntry[]>()
  for (let index = 0; index < goals.length; index += 150) {
    const { docs } = await req.payload.find({
      collection: 'savings-entries', req, depth: 0, pagination: false,
      where: { goal: { in: goals.slice(index, index + 150).map(({ id }) => id) } },
    })
    for (const entry of docs) {
      const id = moneyRelationId(entry.goal)
      if (!id) continue
      const entries = results.get(id) ?? []
      entries.push(entry)
      results.set(id, entries)
    }
  }
  return results
}

async function buildSavingsDashboard(context: SourceContext): Promise<SavingsDashboard> {
  const { market, now, req } = context
  const today = todayDateInput(market, now)
  const goals = await listGoals(context)
  const open = goals.filter(({ closedAt }) => !closedAt)
  const [{ resolve }, entries, cash] = await Promise.all([
    loadGoalSources(open, context),
    findEntries(open, req),
    getTodayCashActivity(req.payload, market, now, req),
  ])
  const views = goals.map((goal) => {
    const source = goal.sourceKind === 'custom' ? { name: goal.name, amountMinor: goal.targetMinor ?? 0 }
      : resolve(goal) ?? { name: goal.name, amountMinor: 0, unavailable: true }
    return getGoalProgress(goal, source, entries.get(goal.id) ?? [], today, market)
  })
  const funds = savingsDailyFunds(cash)
  const reservedTodayMinor = views.reduce((total, view) => total + view.savedTodayMinor, 0)
  const leftTodayMinor = Math.max(0, funds.availableMinor - reservedTodayMinor)
  const allocations = allocateSavingsSuggestions(views, funds.availableMinor, today)
  return {
    market, today, funds: { ...funds, reservedTodayMinor, leftTodayMinor },
    goals: views.map((view) => ({ ...view, suggestedMinor: allocations.get(view.goal.id) ?? 0 })),
  }
}

export async function getSavingsDashboard(now = new Date()) {
  return buildSavingsDashboard(await savingsContext(now))
}

export async function getSavingsGoalChoices(kind: Exclude<GoalSourceKind, 'custom'>, now = new Date()) {
  if (!['expense', 'recurringBill', 'payroll', 'payable', 'person'].includes(kind)) throw new SavingsError('invalidSource')
  return getGoalChoices(kind, await savingsContext(now))
}

export async function getSavingsGoalSource(link: GoalLink, now = new Date()) {
  const input = linkSchema.safeParse(link)
  if (!input.success) throw new SavingsError('invalidSource')
  const context = await savingsContext(now)
  const source = (await loadGoalSources([input.data], context)).resolve(input.data)
  if (!source || source.amountMinor <= 0 || source.unavailable) throw new SavingsError('invalidSource')
  const { name, amountMinor, dueOn, estimated } = source
  return { name, amountMinor, dueOn, estimated }
}

function validateDates(input: { startsOn: string; dueOn: string }) {
  if (input.startsOn > input.dueOn) throw new SavingsError('invalidDates')
}

async function addPriorSavings(goalId: string, input: z.infer<typeof priorSavingsSchema>, { req, market, now }: SourceContext) {
  if (!input.savedAlreadyMinor) return
  await req.payload.create({
    collection: 'savings-entries', req,
    data: {
      goal: goalId, requestId: input.requestId, businessDate: todayDateInput(market, now),
      deltaMinor: input.savedAlreadyMinor, priorSavings: true,
    },
  })
}

async function findSavingsEntry(req: CashRequest, requestId: string) {
  const { docs: [entry] } = await req.payload.find({
    collection: 'savings-entries', req, depth: 0, limit: 1, where: { requestId: { equals: requestId } },
  })
  return entry
}

export async function createSavingsGoal(raw: CreateSavingsGoalInput, now = new Date()) {
  const parsed = createSchema.safeParse(raw)
  if (!parsed.success) throw new SavingsError('invalidGoal')
  const input = parsed.data
  validateDates(input)

  return withSavingsTransaction(now, async (context) => {
    const { market, req } = context
    const current = await listGoals(context, { requestId: { equals: input.requestId } })
    if (current[0]) return current[0]

    let link: GoalLink = { sourceKind: input.sourceKind }
    let name: string
    const targetMinor = input.targetMinor ?? null
    if (input.sourceKind === 'custom') {
      name = input.name
      if ((input.savedAlreadyMinor ?? 0) > input.targetMinor) throw new SavingsError('invalidAmount')
    } else {
      const active = await listGoals(context, { closedAt: { exists: false } })
      const imports = await loadGoalSources([input, ...active], context)
      const source = imports.resolve(input)
      if (!source || source.amountMinor <= 0 || source.unavailable) throw new SavingsError('invalidSource')
      if ((targetMinor ?? 0) > source.amountMinor || (input.savedAlreadyMinor ?? 0) > (targetMinor ?? source.amountMinor)) {
        throw new SavingsError('invalidAmount')
      }
      name = source.name.slice(0, 160)
      link = imports.canonicalLink(input)
      for (const goal of active) {
        if (goalSourceKey(goal) === goalSourceKey(link)) {
          const previousSource = imports.resolve(goal)
          const nextSalary = link.sourceKind === 'payroll' && link.sourcePeriod && goal.sourcePeriod !== link.sourcePeriod
            && previousSource && !previousSource.unavailable && savingsAmountToCover(goal, previousSource) === 0
          if (!nextSalary) throw new SavingsError('duplicateSource')
          await req.payload.update({
            collection: 'savings-goals', id: goal.id, req, data: { closedAt: now.toISOString() },
          })
        }
        const personGoal = link.sourceKind === 'person' && goal.sourceKind === 'payable' && goal.sourceId
          && imports.payablePerson(goal.sourceId) === link.sourceId
        const coveredPayable = link.sourceKind === 'payable' && link.sourceId && goal.sourceKind === 'person'
          && imports.payablePerson(link.sourceId) === goal.sourceId
        if (personGoal || coveredPayable) throw new SavingsError('duplicateSource')
      }
    }
    const goal = await req.payload.create({
      collection: 'savings-goals', req,
      data: {
        ...link, name, targetMinor, requestId: input.requestId, startsOn: input.startsOn, dueOn: input.dueOn,
        targetSetAt: link.sourceKind !== 'custom' && targetMinor != null ? now.toISOString() : null,
        countryCode: market.countryCode, currencyCode: market.currencyCode,
        currencyMinorUnitDigits: market.minorUnitDigits, timeZone: market.timeZone,
      },
    })
    await addPriorSavings(goal.id, input, context)
    return goal
  })
}

export async function editSavingsGoal(raw: EditSavingsGoalInput, now = new Date()) {
  const result = editSchema.safeParse(raw)
  if (!result.success) throw new SavingsError('invalidGoal')
  const input = result.data
  const { id, name, startsOn, dueOn } = input
  validateDates({ startsOn, dueOn })
  return withSavingsTransaction(now, async (context) => {
    const { req, market } = context
    const goal = await goalById(id, context)
    if (goal.closedAt) throw new SavingsError('goalUnavailable')
    if (input.savedAlreadyMinor) {
      const existing = await findSavingsEntry(req, input.requestId)
      if (existing) {
        if (moneyRelationId(existing.goal) !== id || !existing.priorSavings || existing.deltaMinor !== input.savedAlreadyMinor) {
          throw new SavingsError('invalidAmount')
        }
        return goal
      }
    }

    const targetMinor = input.targetMinor === undefined ? goal.targetMinor ?? null : input.targetMinor
    const custom = goal.sourceKind === 'custom'
    if (custom && targetMinor == null) throw new SavingsError('invalidAmount')
    const changed = targetMinor !== (goal.targetMinor ?? null)
    const targetSetAt = !custom && targetMinor != null ? (changed ? now.toISOString() : goal.targetSetAt) : null
    if (changed || input.savedAlreadyMinor) {
      const source: GoalSource | undefined = custom ? { name: goal.name, amountMinor: goal.targetMinor ?? 0 }
        : (await loadGoalSources([goal], context)).resolve(goal)
      if (!source || source.unavailable) throw new SavingsError('goalUnavailable')
      if (!custom && changed && targetMinor != null && targetMinor > source.amountMinor) throw new SavingsError('invalidAmount')
      const entries = await findEntries([goal], req)
      const progress = getGoalProgress(goal, source, entries.get(id) ?? [], todayDateInput(market, now), market)
      const amountToCover = custom ? targetMinor ?? 0 : savingsAmountToCover({ ...goal, targetMinor, targetSetAt }, source)
      if (progress.savedMinor + (input.savedAlreadyMinor ?? 0) > amountToCover) throw new SavingsError('invalidAmount')
    }
    const updated = await req.payload.update({
      collection: 'savings-goals', id, req, data: { name, startsOn, dueOn, targetMinor, targetSetAt },
    })
    await addPriorSavings(id, input, context)
    return updated
  })
}

export async function closeSavingsGoal(id: string, now = new Date()) {
  if (!z.uuid().safeParse(id).success) throw new SavingsError('invalidGoal')
  return withSavingsTransaction(now, async (context) => {
    const goal = await goalById(id, context)
    if (goal.closedAt) return goal
    return context.req.payload.update({
      collection: 'savings-goals', id, req: context.req, data: { closedAt: now.toISOString() },
    })
  })
}

export async function recordSavingsAdjustment(raw: SavingsAdjustmentInput, now = new Date()) {
  const parsed = adjustmentSchema.safeParse(raw)
  if (!parsed.success) throw new SavingsError('invalidAmount')
  const input = parsed.data
  return withSavingsTransaction(now, async (context) => {
    const { req } = context
    const goal = await goalById(input.goalId, context)
    const existing = await findSavingsEntry(req, input.requestId)
    if (existing) {
      if (moneyRelationId(existing.goal) !== goal.id || existing.priorSavings || existing.deltaMinor !== input.deltaMinor) {
        throw new SavingsError('invalidAmount')
      }
      return existing
    }
    const dashboard = await buildSavingsDashboard(context)
    const view = dashboard.goals.find(({ goal: item }) => item.id === goal.id)
    if (input.businessDate !== dashboard.today) throw new SavingsError('dayChanged')
    if (!view || view.status === 'closed' || view.status === 'paid' || view.status === 'unavailable') {
      throw new SavingsError('goalUnavailable')
    }
    if (input.deltaMinor < -view.savedMinor || input.deltaMinor > view.stillNeededMinor) throw new SavingsError('invalidAmount')
    if (input.deltaMinor > 0 && view.status === 'upcoming') throw new SavingsError('goalUnavailable')
    if (input.deltaMinor > dashboard.funds.leftTodayMinor && !input.aboveBudgetConfirmed) throw new SavingsError('aboveBudget')

    return req.payload.create({
      collection: 'savings-entries', req,
      data: {
        goal: goal.id, requestId: input.requestId, businessDate: dashboard.today,
        deltaMinor: input.deltaMinor, note: input.note || null,
      },
    })
  })
}

export async function getSavingsHistory(id: string, page: number, now = new Date()) {
  if (!z.uuid().safeParse(id).success || !Number.isSafeInteger(page) || page < 1) {
    throw new SavingsError('invalidGoal')
  }
  const context = await savingsContext(now)
  await goalById(id, context)
  const { req } = context
  const result = await req.payload.find({
    collection: 'savings-entries', req, depth: 0, limit: 15, page, sort: ['-createdAt', '-id'],
    where: { goal: { equals: id } },
  })
  return { entries: result.docs, hasNextPage: result.hasNextPage }
}
