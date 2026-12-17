import { toMarketDateInput } from './calendar'
import { summarizeSalesPayments, type CashBalances } from './cash'
import type { MarketProfile } from './market'
import type { SavingsEntry, SavingsGoal } from '@/payload-types'

export type GoalSourceKind = SavingsGoal['sourceKind']
export type GoalLink = Pick<SavingsGoal, 'sourceKind' | 'sourceId' | 'sourcePeriod'>
export type GoalSource = {
  amountMinor: number
  dueOn?: string
  estimated?: boolean
  href?: string
  name: string
  payments?: GoalPayment[]
  unavailable?: boolean
}
export type GoalPayment = { id: string; at: string; amountMinor: number }
export type GoalChoice = { id: string; label: string; dueOn?: string; canForecast?: boolean }
export type GoalStatus = 'active' | 'upcoming' | 'overdue' | 'funded' | 'paid' | 'closed' | 'unavailable'
export type GoalView = {
  goal: SavingsGoal
  status: GoalStatus
  owedMinor: number
  sourceBalanceMinor: number
  savedMinor: number
  savedTodayMinor: number
  stillNeededMinor: number
  dailyTargetMinor: number
  suggestedMinor: number
  usedForPaymentsMinor: number
  estimated: boolean
  sourceHref?: string
}

type SalesActivity = Parameters<typeof summarizeSalesPayments>[0] & { otherOut: CashBalances; ownerPickup: CashBalances }

export function savingsDailyFunds(activity: SalesActivity) {
  const { salesMinor, paidMinor, salesPaymentAdjustmentMinor } = summarizeSalesPayments(activity).total
  const { otherOut, ownerPickup } = activity
  const paidOutMinor = paidMinor - otherOut.cashMinor - otherOut.bankMinor - ownerPickup.cashMinor - ownerPickup.bankMinor
  const salesReceiptsMinor = salesMinor + (salesPaymentAdjustmentMinor ?? 0)
  return {
    salesReceiptsMinor,
    paidOutMinor,
    availableMinor: Math.max(0, salesReceiptsMinor - paidOutMinor),
  }
}

export type SavingsDashboard = {
  today: string
  market: MarketProfile
  goals: GoalView[]
  funds: ReturnType<typeof savingsDailyFunds> & { reservedTodayMinor: number; leftTodayMinor: number }
}

export function getGoalProgress(goal: SavingsGoal, source: GoalSource, entries: SavingsEntry[], today: string, market: MarketProfile): GoalView {
  const end = goal.closedAt ?? '\uffff'
  const events = [
    ...entries.map((entry) => ({
      id: entry.id, at: entry.createdAt, day: entry.priorSavings ? undefined : entry.businessDate,
      delta: entry.deltaMinor, payment: false,
    })),
    ...(source.payments ?? []).filter(({ at }) => at >= goal.createdAt && at <= end).map((payment) => ({
      id: payment.id, at: payment.at, day: toMarketDateInput(payment.at, market),
      delta: -payment.amountMinor, payment: true,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at) || Number(b.payment) - Number(a.payment) || a.id.localeCompare(b.id))

  let savedBeforeToday = 0
  let savedTodayMinor = 0
  let usedForPaymentsMinor = 0
  for (const event of events) {
    if (event.delta > 0) {
      if (event.day === today) savedTodayMinor += event.delta
      else savedBeforeToday += event.delta
      continue
    }
    let amount = Math.min(-event.delta, savedBeforeToday + savedTodayMinor)
    if (event.payment) {
      usedForPaymentsMinor += amount
      const fromEarlier = Math.min(savedBeforeToday, amount)
      savedBeforeToday -= fromEarlier
      savedTodayMinor -= amount - fromEarlier
    } else {
      const fromToday = Math.min(savedTodayMinor, amount)
      savedTodayMinor -= fromToday
      amount -= fromToday
      savedBeforeToday -= amount
    }
  }

  const sourceBalanceMinor = Math.max(0, source.amountMinor)
  const owedMinor = savingsAmountToCover(goal, source)
  const savedMinor = goal.closedAt || source.unavailable ? 0 : Math.min(owedMinor, savedBeforeToday + savedTodayMinor)
  savedTodayMinor = Math.max(0, savedMinor - savedBeforeToday)
  const stillNeededMinor = owedMinor - savedMinor
  const status = goal.closedAt ? 'closed' : source.unavailable ? 'unavailable' : owedMinor === 0 ? 'paid'
    : stillNeededMinor === 0 ? 'funded' : goal.startsOn > today ? 'upcoming' : goal.dueOn < today ? 'overdue' : 'active'
  const days = savingDays(today, goal.dueOn)
  const dailyTargetMinor = status === 'active' || status === 'overdue'
    ? Math.max(0, Math.ceil((stillNeededMinor + savedTodayMinor) / days) - savedTodayMinor) : 0

  return {
    goal, status, owedMinor, sourceBalanceMinor, savedMinor, savedTodayMinor, stillNeededMinor, dailyTargetMinor,
    suggestedMinor: 0, usedForPaymentsMinor, estimated: Boolean(source.estimated), sourceHref: source.href,
  }
}

function savingDays(from: string, through: string) {
  return Math.max(1, (Date.parse(through) - Date.parse(from)) / 86_400_000 + 1)
}

export function getSavingsPace({ goal, stillNeededMinor, suggestedMinor }: Pick<GoalView, 'goal' | 'stillNeededMinor' | 'suggestedMinor'>, today: string) {
  const from = goal.startsOn > today ? goal.startsOn : today
  return {
    dailyNeededMinor: Math.ceil(stillNeededMinor / savingDays(from, goal.dueOn)),
    daysAtSuggestedRate: stillNeededMinor === 0 ? 0 : suggestedMinor > 0 ? Math.ceil(stillNeededMinor / suggestedMinor) : null,
  }
}

export function savingsAmountToCover(goal: Pick<SavingsGoal, 'sourceKind' | 'targetMinor' | 'targetSetAt' | 'createdAt' | 'closedAt'>, source: GoalSource) {
  const balance = Math.max(0, source.amountMinor)
  if (goal.sourceKind === 'custom' || goal.targetMinor == null) return balance

  const since = goal.targetSetAt ?? goal.createdAt
  const paidTowardTarget = (source.payments ?? []).reduce((sum, payment) =>
    payment.at >= since && (!goal.closedAt || payment.at <= goal.closedAt) ? sum + payment.amountMinor : sum, 0)
  return Math.min(balance, Math.max(0, goal.targetMinor - paidTowardTarget))
}

export function allocateSavings(demands: { id: string; amountMinor: number }[], availableMinor: number) {
  const budget = BigInt(Math.max(0, availableMinor))
  const total = demands.reduce((sum, demand) => sum + BigInt(demand.amountMinor), 0n)
  if (budget >= total) return new Map(demands.map(({ id, amountMinor }) => [id, amountMinor]))

  const shares = demands.filter(({ amountMinor }) => amountMinor > 0).map(({ id, amountMinor }) => {
    const weighted = budget * BigInt(amountMinor)
    return { id, amount: Number(weighted / total), remainder: weighted % total }
  })
  shares.sort((a, b) => a.remainder === b.remainder ? a.id.localeCompare(b.id) : a.remainder > b.remainder ? -1 : 1)
  const remainder = Number(budget) - shares.reduce((sum, { amount }) => sum + amount, 0)
  return new Map(shares.map(({ id, amount }, index) => [id, amount + Number(index < remainder)]))
}

export function allocateSavingsSuggestions(
  views: (Pick<GoalView, 'status' | 'savedMinor' | 'savedTodayMinor' | 'stillNeededMinor'>
    & { goal: Pick<SavingsGoal, 'id' | 'startsOn' | 'dueOn'> })[],
  availableMinor: number,
  today: string,
) {
  const reservedTodayMinor = views.reduce((sum, view) => sum + view.savedTodayMinor, 0)
  const leftTodayMinor = Math.max(0, availableMinor - reservedTodayMinor)
  if (leftTodayMinor === 0) return new Map<string, number>()

  const goals = views.filter(({ status, goal }) =>
    status === 'active' || status === 'overdue' || (status === 'funded' && goal.startsOn <= today))
  const reservedForGoals = goals.reduce((sum, view) => sum + view.savedTodayMinor, 0)
  const budget = leftTodayMinor + reservedForGoals

  // Work from the start-of-day balances so confirming a suggestion applies to that goal's share.
  const dailyShares = allocateSavings(goals.map(({ goal, stillNeededMinor, savedTodayMinor }) => ({
    id: goal.id, amountMinor: Math.ceil((stillNeededMinor + savedTodayMinor) / savingDays(today, goal.dueOn)),
  })), budget)
  const suggestions = allocateSavings(goals.map(({ goal, savedTodayMinor }) => ({
    id: goal.id, amountMinor: Math.max(0, (dailyShares.get(goal.id) ?? 0) - savedTodayMinor),
  })), leftTodayMinor)
  let extraBudget = leftTodayMinor - [...suggestions.values()].reduce((sum, amount) => sum + amount, 0)
  if (extraBudget === 0) return suggestions

  const catchUpShares = allocateSavings(goals.map(({ goal, savedMinor, stillNeededMinor }) => {
    const scheduledDays = savingDays(goal.startsOn, goal.dueOn)
    const elapsedDays = Math.min(scheduledDays, savingDays(goal.startsOn, today))
    const days = BigInt(scheduledDays)
    const scheduledAmount = Number((BigInt(savedMinor + stillNeededMinor) * BigInt(elapsedDays) + days - 1n) / days)
    return { id: goal.id, amountMinor: Math.max(0, scheduledAmount - savedMinor - (suggestions.get(goal.id) ?? 0)) }
  }), extraBudget)
  for (const [id, amount] of catchUpShares) {
    suggestions.set(id, (suggestions.get(id) ?? 0) + amount)
    extraBudget -= amount
  }
  if (extraBudget === 0) return suggestions

  const laterDeadlines = new Map<string, { id: string; amountMinor: number }[]>()
  for (const { goal, stillNeededMinor } of goals) {
    const amountMinor = stillNeededMinor - (suggestions.get(goal.id) ?? 0)
    if (amountMinor <= 0) continue
    const amounts = laterDeadlines.get(goal.dueOn) ?? []
    amounts.push({ id: goal.id, amountMinor })
    laterDeadlines.set(goal.dueOn, amounts)
  }
  for (const deadline of [...laterDeadlines.keys()].sort().reverse()) {
    if (extraBudget === 0) break
    const shares = allocateSavings(laterDeadlines.get(deadline) ?? [], extraBudget)
    for (const [id, amount] of shares) {
      suggestions.set(id, (suggestions.get(id) ?? 0) + amount)
      extraBudget -= amount
    }
  }
  return suggestions
}

export function goalSourceKey(source: GoalLink) {
  if (source.sourceKind === 'custom') return null
  if (source.sourceKind === 'recurringBill') return `expense:${source.sourceId}:${source.sourcePeriod}`
  return `${source.sourceKind}:${source.sourceId}`
}
