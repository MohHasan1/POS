import config from '@payload-config'
import { getPayload } from 'payload'

import { resolveBusinessReportPeriod } from '@/lib/business-report-periods'
import { cashMovementCanChangeShift, cashMovementShift, cashShiftRange, cashShiftView, type CashShift, type CashShiftSummary, type CashWorkShift } from '@/lib/cash-shifts'
import type { BusinessReportFilter, BusinessReportRange } from '@/lib/business-report-types'
import { dateInputToISOString, todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { cashDeltas, type CashBalances, type CashMovementInput, type CashMovementShiftInput, type CashOpeningInput, type DailyCashOpeningInput } from '@/lib/cash'
import { getMarketProfile, type MarketProfile } from '@/lib/market'
import type { CashLedger } from '@/payload-types'

import { getCashOpening, type CashRequest } from './cash-postings'
import { getPaymentSources } from './cash-payment-sources'
import { cashOpeningOnDay, cashReportDay, dailyOpeningId, dailyOpeningSource, openingForFullDay, openingSnapshotSource, originalOpeningAmounts } from './cash-opening'
import { addBalances, cashLedgerExcludingSalesVat, cashShiftTimes, summarizeCashActivity, usesRecordedBalance, type CashOpeningBalance, type PaymentSource } from './cash-report-ledger'
import { areShopSettingsComplete, marketContextFromSettings } from './settings'

const pageSize = 20
const emptyOpening = { cashMinor: 0, bankMinor: 0 }
const recordedTime = (row: CashLedger) => row.effectiveAt

function rowsThrough(rows: readonly CashLedger[], range: BusinessReportRange, now: Date, rangeTime = recordedTime) {
  const asOf = now.toISOString()
  return rows.filter((row) => row.kind !== 'opening' &&
    row.effectiveAt <= asOf && (!range.end || rangeTime(row) < range.end))
}

function rowsInRange(rows: CashLedger[], { start, end }: BusinessReportRange, rangeTime = recordedTime) {
  return rows.filter((row) => {
    const effectiveAt = rangeTime(row)
    return (!start || effectiveAt >= start) && (!end || effectiveAt < end)
  })
}

export function summarizeCash(
  opening: CashOpeningBalance, rows: readonly CashLedger[], range: BusinessReportRange, now: Date,
  paymentSources?: Map<string, PaymentSource>, rangeTime = recordedTime,
) {
  if (opening.effectiveAt > now.toISOString() ||
    (range.end && opening.effectiveAt >= range.end && range.start !== range.end)) return null
  const carried = { cashMinor: opening.cashMinor, bankMinor: opening.bankMinor }
  const history = []
  for (const row of rowsThrough(rows, range, now, rangeTime)) {
    if (row.effectiveAt < opening.effectiveAt) continue
    if (range.start && rangeTime(row) < range.start) addBalances(carried, row)
    else history.push(row)
  }
  const { net, moneyIn, moneyOut, breakdown } = summarizeCashActivity(history, paymentSources)
  const closing = { ...carried }
  addBalances(closing, net)
  return { carried, history, moneyIn, moneyOut, closing, breakdown }
}

function shiftSummary(
  balances: ReturnType<typeof summarizeCash>,
  activity: Pick<ReturnType<typeof summarizeCashActivity>, 'moneyIn' | 'moneyOut' | 'breakdown'>,
  openingOwnerPickup = emptyOpening,
): CashShiftSummary {
  const { moneyIn, moneyOut, breakdown } = balances ?? activity
  return {
    opening: balances?.carried ?? null, closing: balances?.closing ?? null,
    openingOwnerPickup, moneyIn, moneyOut, ownerPickup: breakdown.ownerPickup,
  }
}

export async function cashTransaction<T>(work: (req: CashRequest) => Promise<T>) {
  const payload = await getPayload({ config })
  const transactionID = await payload.db.beginTransaction()
  if (transactionID === null) throw new Error('The database cannot start a cash transaction.')
  try {
    const result = await work({ payload, transactionID })
    await payload.db.commitTransaction(transactionID)
    return result
  } catch (error) {
    await payload.db.rollbackTransaction(transactionID).catch(() => undefined)
    throw error
  }
}

function handoverId(market: MarketProfile, date: string) {
  return `${market.countryCode}:${date}`
}

export async function startEveningShift(businessDate: string, time?: Date) {
  return cashTransaction(async (req) => {
    const settings = await req.payload.findGlobal({ slug: 'shop-settings', req, depth: 0 })
    if (!areShopSettingsComplete(settings)) throw new Error('Complete Business Information first.')
    const { profile } = marketContextFromSettings(settings)
    const now = time ?? new Date()
    const id = handoverId(profile, businessDate)
    const existing = await req.payload.findByID({ collection: 'cash-handovers', id, req, depth: 0, disableErrors: true })
    if (existing) return existing
    if (businessDate !== todayDateInput(profile, now)) throw new Error('Start the evening shift on the current business day.')
    return req.payload.create({
      collection: 'cash-handovers', req, depth: 0,
      data: { id, businessDate, countryCode: profile.countryCode, startedAt: now.toISOString() },
    })
  })
}

export async function startCashTracking({ basis, ...balances }: CashOpeningInput) {
  return cashTransaction(async (req) => {
    const existing = await getCashOpening(req.payload, req)
    if (existing) return existing
    const settings = await req.payload.findGlobal({ slug: 'shop-settings', req, depth: 0 })
    if (!areShopSettingsComplete(settings)) {
      throw new Error('Complete Business Information before starting cash tracking.')
    }
    const { profile } = marketContextFromSettings(settings)
    const now = new Date()
    const effectiveAt = basis === 'startOfDay'
      ? dateInputToISOString(todayDateInput(profile, now), profile) : now.toISOString()
    return req.payload.create({
      collection: 'cash-ledger', req, depth: 0,
      data: {
        ...balances, id: 'opening', kind: 'opening', effectiveAt,
        countryCode: profile.countryCode, currencyCode: profile.currencyCode,
      },
    })
  })
}

export async function getCurrentCashBalances(now = new Date(), req?: CashRequest) {
  const payload = req?.payload ?? await getPayload({ config })
  const initial = await getCashOpening(payload, req)
  if (!initial) return null
  const market = getMarketProfile(initial.countryCode)

  return getCashMovementBalances(market, todayDateInput(market, now), now, req)
}

export async function saveDailyCashOpening({ date, ...amounts }: DailyCashOpeningInput) {
  return cashTransaction(async (req) => {
    const settings = await req.payload.findGlobal({ slug: 'shop-settings', req, depth: 0 })
    if (!areShopSettingsComplete(settings)) throw new Error('Complete Business Information first.')
    const { profile } = marketContextFromSettings(settings)
    if (date > todayDateInput(profile)) throw new Error('Choose today or an earlier date for opening balances.')

    const id = dailyOpeningId(profile, date)
    const { countryCode, currencyCode } = profile
    const effectiveAt = dateInputToISOString(date, profile)
    const initial = await getCashOpening(req.payload, req)
    if (!initial) {
      await req.payload.create({ collection: 'cash-ledger', req, depth: 0, data: {
        id: 'opening', kind: 'opening', effectiveAt, countryCode, currencyCode,
        cashMinor: 0, bankMinor: 0, source: dailyOpeningSource(date),
      } })
    }
    const existing = await req.payload.findByID({ collection: 'cash-ledger', req, depth: 0, id, disableErrors: true })
    if (existing) return req.payload.update({ collection: 'cash-ledger', req, depth: 0, id,
      data: { ...amounts, source: openingSnapshotSource(existing) },
    })
    return req.payload.create({ collection: 'cash-ledger', req, depth: 0, data: {
      ...amounts, id, kind: 'opening', effectiveAt, countryCode, currencyCode,
    } })
  })
}

export async function recordCashMovement(input: CashMovementInput) {
  return cashTransaction(async (req) => {
    const existing = await req.payload.findByID({
      collection: 'cash-ledger', req, id: input.id, depth: 0, disableErrors: true,
    })
    if (existing) return existing

    const settings = await req.payload.findGlobal({ slug: 'shop-settings', req, depth: 0 })
    if (!areShopSettingsComplete(settings)) throw new Error('Complete Business Information first.')
    const { profile } = marketContextFromSettings(settings)
    const now = new Date()
    const today = todayDateInput(profile, now)
    const date = input.date
    if (date > today || (input.kind === 'reconcile' && date !== today)) {
      throw new Error('Use today for a count and today or an earlier date for other movements.')
    }
    const effectiveAt = date === today ? now.toISOString() : dateInputToISOString(date, profile)
    const balances = await cashMovementDeltas(input, now, req)
    if (input.kind === 'outflow' || input.kind === 'transfer') {
      const available = await getCashMovementBalances(profile, date, now, req)
      if (available && (['cashMinor', 'bankMinor'] as const).some((account) => -balances[account] > Math.max(0, available[account]))) {
        throw new Error('The amount exceeds the available balance.')
      }
    }
    return req.payload.create({
      collection: 'cash-ledger', req, depth: 0,
      data: {
        ...balances, id: input.id, kind: input.kind, note: input.note, effectiveAt,
        source: `${input.kind}:net:${input.id}`,
        countryCode: profile.countryCode, currencyCode: profile.currencyCode,
      },
    })
  })
}

export async function changeCashMovementShift({ movementId, shift }: CashMovementShiftInput, now = new Date()) {
  return cashTransaction(async (req) => {
    const settings = await req.payload.findGlobal({ slug: 'shop-settings', req, depth: 0 })
    const { profile } = marketContextFromSettings(settings)
    const movement = await req.payload.findByID({ collection: 'cash-ledger', id: movementId, req, depth: 0, disableErrors: true })
    if (!movement || movement.countryCode !== profile.countryCode || movement.effectiveAt > now.toISOString() ||
        !cashMovementCanChangeShift(movement)) return { status: 'unavailable' as const }

    const businessDate = toMarketDateInput(movement.effectiveAt, profile)
    const handover = await req.payload.findByID({
      collection: 'cash-handovers', id: handoverId(profile, businessDate), req, depth: 0, disableErrors: true,
    })
    if (!handover || handover.startedAt > now.toISOString() || handover.startedAt <= dateInputToISOString(businessDate, profile)) {
      return { status: 'noHandover' as const }
    }
    if (cashMovementShift(movement, handover.startedAt) !== shift) {
      await req.payload.update({ collection: 'cash-ledger', id: movement.id, req, depth: 0, data: { shiftOverride: shift } })
    }
    return { status: 'saved' as const }
  })
}

export async function getCashMovementBalances(
  market: MarketProfile, date: string, now = new Date(), req?: CashRequest,
): Promise<CashBalances | null> {
  const report = await getCashReport({ period: 'custom', startDate: date, endDate: date }, market, 1, now, req)
  return report.balances?.closing ?? null
}

function legacyOpeningLookup(initial: CashLedger | null, openings: CashLedger[], rows: CashLedger[], market: MarketProfile) {
  const earliestCountByDay = new Map<string, string>()
  for (const row of rows) {
    if (!usesRecordedBalance(row)) continue
    const date = toMarketDateInput(row.effectiveAt, market)
    const earliest = earliestCountByDay.get(date)
    if (!earliest || row.createdAt < earliest) earliestCountByDay.set(date, row.createdAt)
  }

  // VAT on a past withdrawal depends on the original opening in use when it was recorded.
  const originalOpenings = openings.filter((entry) => {
    const earliest = earliestCountByDay.get(toMarketDateInput(entry.effectiveAt, market))
    return earliest && entry.createdAt <= earliest
  }).map(originalOpeningAmounts)
  return (time: string) => {
    const { opening } = cashOpeningOnDay(initial, originalOpenings, market, toMarketDateInput(time, market))
    return opening && opening.effectiveAt <= time ? opening : null
  }
}

async function reportLedgerExcludingSalesVat(
  payload: CashRequest['payload'], rows: CashLedger[], paymentSources: Map<string, PaymentSource>,
  initial: CashLedger | null, openings: CashLedger[], market: MarketProfile, req?: CashRequest,
) {
  const normalize = (entries: CashLedger[]) => cashLedgerExcludingSalesVat(
    payload, entries, paymentSources, legacyOpeningLookup(initial, openings, entries, market), req,
  )
  const normalized = await normalize(rows)
  const originalClosings = new Map<string, CashLedger[]>()
  for (const row of rows) {
    const { kind, source } = row
    const prefix = `${kind}:close:`
    if ((kind !== 'reconcile' && kind !== 'ownerPickup') || !source?.startsWith(prefix)) continue
    const key = source.slice(prefix.length)
    const entries = originalClosings.get(key) ?? []
    entries.push(row)
    originalClosings.set(key, entries)
  }
  const recorded = new Map<string, CashLedger>()

  // Keep the VAT basis of old closing movements tied to the activity recorded at the time.
  for (const movements of originalClosings.values()) {
    const ids = new Set(movements.map(({ id }) => id))
    const { effectiveAt } = movements[0]
    const recordedThrough = movements.reduce((earliest, row) => row.createdAt < earliest ? row.createdAt : earliest, movements[0].createdAt)
    const beforeClose = rows.filter((row) => row.effectiveAt <= effectiveAt)
    const snapshot = beforeClose.filter((row) => row.createdAt <= recordedThrough || ids.has(row.id))
    if (snapshot.length === beforeClose.length) continue
    for (const row of await normalize(snapshot)) {
      if (ids.has(row.id)) recorded.set(row.id, row)
    }
  }
  return recorded.size ? normalized.map((row) => recorded.get(row.id) ?? row) : normalized
}

async function cashMovementDeltas(input: CashMovementInput, now: Date, req: CashRequest): Promise<CashBalances> {
  if (input.kind === 'transfer') {
    const balances = cashDeltas(input.account, -input.amountMinor)
    addBalances(balances, cashDeltas(input.account === 'cash' ? 'bank' : 'cash', input.amountMinor))
    return balances
  }

  const amounts = 'account' in input ? {
    cashMinor: input.account === 'cash' ? input.amountMinor : undefined,
    bankMinor: input.account === 'bank' ? input.amountMinor : undefined,
  } : input

  if (input.kind === 'reconcile') {
    const current = await getCurrentCashBalances(now, req)
    if (!current) throw new Error('Enter your starting balances first.')
    if (!input.note.trim()) throw new Error('Enter a reason for the count correction.')
    return {
      cashMinor: amounts.cashMinor === undefined ? 0 : amounts.cashMinor - current.cashMinor,
      bankMinor: amounts.bankMinor === undefined ? 0 : amounts.bankMinor - current.bankMinor,
    }
  }

  const sign = input.kind === 'outflow' ? -1 : 1
  return { cashMinor: amounts.cashMinor ? amounts.cashMinor * sign : 0, bankMinor: amounts.bankMinor ? amounts.bankMinor * sign : 0 }
}

export async function getCashReport(
  filter: BusinessReportFilter, market: MarketProfile, requestedPage: number | 'all',
  now = new Date(), req?: CashRequest, requestedShift?: CashShift,
  snapshot?: { recordedThrough: string; closingSources: string[] },
) {
  const payload = req?.payload ?? await getPayload({ config })
  const { selected } = resolveBusinessReportPeriod(filter, market, now)
  const today = todayDateInput(market, now)
  const currentPeriod = filter.period === 'today' || filter.period === 'month' || filter.period === 'year' || filter.period === 'all'
  const date = currentPeriod ? today : cashReportDay(selected, market, now)
  const dayStart = dateInputToISOString(date, market)
  const singleDay = filter.period === 'today' || filter.period === 'yesterday' ||
    (filter.period === 'custom' && selected.start === dayStart && selected.end &&
      toMarketDateInput(new Date(Date.parse(selected.end) - 1), market) === date)
  const viewDay = singleDay && requestedShift !== undefined ? date : null
  const handover = viewDay ? await payload.findByID({
    collection: 'cash-handovers', id: handoverId(market, viewDay), req, depth: 0, disableErrors: true,
  }) : null
  const initial = await getCashOpening(payload, req)
  const { docs } = await payload.find({
    collection: 'cash-ledger', req, depth: 0, pagination: false,
    sort: ['-effectiveAt', '-createdAt', 'id'],
    where: {
      effectiveAt: { less_than_equal: now.toISOString() }, countryCode: { equals: market.countryCode },
      ...(snapshot && { or: [
        { createdAt: { less_than_equal: snapshot.recordedThrough } },
        { source: { in: snapshot.closingSources } },
      ] }),
    },
  })
  const handoverAt = handover && handover.startedAt <= now.toISOString() ? handover.startedAt : null
  const { range, ...view } = cashShiftView(requestedShift ?? 'total', viewDay, today, handoverAt, selected)
  const storedRows = rowsThrough(docs, selected, now)
  const rangeTime = cashShiftTimes(storedRows, dayStart, handoverAt)
  const openings = docs.filter(({ kind }) => kind === 'opening')
    .map((row) => snapshot && row.updatedAt > snapshot.recordedThrough ? originalOpeningAmounts(row) : row)
  const usesVat = market.taxMode === 'saudiVat'
  const paymentSources = await getPaymentSources(payload, usesVat ? storedRows : rowsInRange(storedRows, range, rangeTime), req)
  const through = usesVat
    ? await reportLedgerExcludingSalesVat(payload, storedRows, paymentSources, initial, openings, market, req)
    : storedRows
  const rows = rowsInRange(through, range, rangeTime)
  const activity = summarizeCashActivity(rows, paymentSources)
  const { opening, daily } = cashOpeningOnDay(initial, openings, market, date)
  const balanceRange = daily && view.shift === 'total' ? { ...range, start: dayStart } : range
  const reportOpening = opening && openingForFullDay(opening, through, dayStart, date, market)
  const balancesFor = (period: BusinessReportRange) =>
    reportOpening && summarizeCash(reportOpening, through, period, now, paymentSources, rangeTime)
  const balances = balancesFor(balanceRange)
  const dayBalances = balances && balanceRange.start !== dayStart
    ? balancesFor({ ...balanceRange, start: dayStart })
    : balances
  // Evening opens with the physical handover. Keep Morning's withdrawals available for the business view.
  const openingOwnerPickup = view.shift === 'evening' && dayBalances && balances ? {
    cashMinor: dayBalances.breakdown.ownerPickup.cashMinor - balances.breakdown.ownerPickup.cashMinor,
    bankMinor: dayBalances.breakdown.ownerPickup.bankMinor - balances.breakdown.ownerPickup.bankMinor,
  } : emptyOpening
  function summarizeShift(shift: 'morning' | 'evening', priorPickup?: CashBalances) {
    const period = cashShiftRange(shift, selected, handoverAt)
    const shiftBalances = balancesFor(period)
    const shiftActivity = shiftBalances ?? summarizeCashActivity(rowsInRange(through, period, rangeTime), paymentSources)
    return shiftSummary(shiftBalances, shiftActivity, shiftBalances ? priorPickup : undefined)
  }
  const morning = view.shift === 'total' && view.available
    ? handoverAt ? summarizeShift('morning') : shiftSummary(balances, activity)
    : null
  const shiftSummaries = morning ? {
    morning,
    evening: handoverAt ? summarizeShift('evening', morning.closing ? morning.ownerPickup : undefined) : null,
  } : null
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const page = requestedPage === 'all' ? 1 : Math.min(Math.max(1, requestedPage), totalPages)
  const historyPage = requestedPage === 'all' ? rows : rows.slice((page - 1) * pageSize, page * pageSize)
  const history = historyPage.map((row) => ({
    ...row,
    shift: handoverAt ? (rangeTime(row) < handoverAt ? 'morning' : 'evening') as CashWorkShift : null,
    canChangeShift: Boolean(handoverAt && handoverAt > dayStart) && cashMovementCanChangeShift(row),
    stockPurchasePayment: Boolean(row.source?.startsWith('stockPurchase:') ||
      paymentSources.get(row.source ?? '')?.kind === 'stockPurchasesPaid'),
  }))
  return {
    view,
    shiftSummaries,
    openingOwnerPickup,
    startedAt: initial?.effectiveAt ?? null,
    dailyBalanceDate: daily && !singleDay ? date : null,
    openingEditor: { date, balances: dayBalances?.carried ?? emptyOpening },
    balances: balances ? { carried: balances.carried, closing: balances.closing,
      moneyIn: balances.moneyIn, moneyOut: balances.moneyOut, breakdown: balances.breakdown,
      current: !(view.shift === 'morning' && handoverAt) && (!range.end || range.end >= now.toISOString()) } : null,
    activity: { ...activity, history, page, totalPages,
      includesBeforeOpening: Boolean(balances && reportOpening && rows.some(({ effectiveAt }) => effectiveAt < reportOpening.effectiveAt)) },
  }
}

export type CashReport = Awaited<ReturnType<typeof getCashReport>>

export async function getExpenseCashLinks(market: MarketProfile) {
  const payload = await getPayload({ config })
  const [{ docs }, { docs: linkedExpenses }] = await Promise.all([
    payload.find({
      collection: 'cash-ledger', depth: 0, pagination: false, sort: '-effectiveAt',
      where: { kind: { equals: 'payment' }, activeSource: { exists: true } },
    }),
    payload.find({
      collection: 'expenses', depth: 0, pagination: false, select: { cashPayment: true },
      where: { cashPayment: { exists: true } },
    }),
  ])
  const claims = new Map(linkedExpenses.map(({ id, cashPayment }) => [cashPayment, id]))
  const sources = await getPaymentSources(payload, docs)
  return docs.filter(({ cashMinor, bankMinor, activeSource }) =>
    (cashMinor < 0 || bankMinor < 0) && sources.get(activeSource ?? '')?.kind !== 'stockPurchasesPaid')
    .map(({ activeSource, cashMinor, bankMinor, note, effectiveAt }) => {
      const id = activeSource!.slice('payment:'.length)
      return {
        id, claimedBy: claims.get(id),
        method: cashMinor < 0 ? 'cash' as const : 'bank' as const,
        amountMinor: -(cashMinor + bankMinor),
        date: toMarketDateInput(effectiveAt, market),
        label: note || '',
      }
    })
}

export type ExpenseCashLink = Awaited<ReturnType<typeof getExpenseCashLinks>>[number]
