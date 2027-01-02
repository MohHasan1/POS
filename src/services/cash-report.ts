import config from '@payload-config'
import { getPayload } from 'payload'

import { resolveBusinessReportPeriod } from '@/lib/business-report-periods'
import { cashMovementCanChangeShift, cashMovementShift, cashShiftRange, cashShiftView, type CashShift, type CashShiftSummary, type CashWorkShift } from '@/lib/cash-shifts'
import type { BusinessReportFilter, BusinessReportRange } from '@/lib/business-report-types'
import { dateInputToISOString, shiftCalendarDate, todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { cashMovementDeltas, cashMovementExceedsBalance, type CashBalances, type CashMovementInput, type CashMovementShiftInput, type CashOpeningInput, type DailyCashOpeningInput } from '@/lib/cash'
import { moneyRelationId } from '@/lib/money-accounts'
import { getMarketProfile, type MarketProfile } from '@/lib/market'
import type { CashLedger } from '@/payload-types'

import { getCashOpening, type CashRequest } from './cash-postings'
import { getPaymentSources } from './cash-payment-sources'
import { cashOpeningOnDay, cashReportDay, dailyOpeningId, dailyOpeningSource, openingForFullDay, openingSnapshotSource, originalOpeningAmounts } from './cash-opening'
import { addBalances, groupCashMovements, cashLedgerExcludingSalesVat, cashShiftTimes, receiptInvoiceId, summarizeCashActivity, summarizeMoneyOut, usesRecordedBalance, type CashOpeningBalance, type PaymentSource } from './cash-report-ledger'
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
  const { net, moneyIn, moneyOut, moneyAdded, breakdown } = summarizeCashActivity(history, paymentSources)
  const closing = { ...carried }
  addBalances(closing, net)
  return { carried, history, moneyIn, moneyOut, moneyAdded, closing, breakdown }
}

function shiftSummary(
  balances: ReturnType<typeof summarizeCash>,
  activity: Pick<ReturnType<typeof summarizeCashActivity>, 'moneyIn' | 'moneyOut' | 'moneyAdded' | 'breakdown'>,
  openingOwnerPickup = emptyOpening,
): CashShiftSummary {
  const { moneyIn, moneyOut, moneyAdded, breakdown } = balances ?? activity
  return {
    opening: balances?.carried ?? null, closing: balances?.closing ?? null,
    openingOwnerPickup, moneyIn, moneyOut, moneyAdded, ownerPickup: breakdown.ownerPickup,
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

export async function recordCashMovement(input: CashMovementInput, nowOverride?: Date) {
  return cashTransaction(async (req) => {
    const existing = await req.payload.findByID({
      collection: 'cash-ledger', req, id: input.id, depth: 0, disableErrors: true,
    })
    if (existing) return existing

    const settings = await req.payload.findGlobal({ slug: 'shop-settings', req, depth: 0 })
    if (!areShopSettingsComplete(settings)) throw new Error('Complete Business Information first.')
    const { profile } = marketContextFromSettings(settings)
    const now = nowOverride ?? new Date()
    const today = todayDateInput(profile, now)
    const { date, shift } = input
    if (date > today || (input.kind === 'reconcile' && date !== today)) {
      throw new Error('Use today for a count and today or an earlier date for other movements.')
    }
    const dayStart = dateInputToISOString(date, profile)
    const handover = shift ? await req.payload.findByID({
      collection: 'cash-handovers', id: handoverId(profile, date), req, depth: 0, disableErrors: true,
    }) : null
    const handoverAt = handover && handover.startedAt <= now.toISOString() ? handover.startedAt : null
    if (shift && !handoverAt && (shift === 'evening' || date !== today)) {
      throw new Error('This date has no saved Morning and Evening split.')
    }
    if (shift === 'morning' && handoverAt && handoverAt <= dayStart) {
      throw new Error('Morning has no time before Evening started.')
    }
    const effectiveAt = date === today ? now.toISOString() : shift === 'evening' && handoverAt ? handoverAt : dayStart
    const shiftOverride = shift && handoverAt && cashMovementShift({ effectiveAt }, handoverAt) !== shift ? shift : undefined
    if (input.kind === 'reconcile' && shiftOverride) throw new Error('Record the count in the active shift.')
    const current = input.kind === 'reconcile' ? await getCurrentCashBalances(now, req) : null
    const balances = cashMovementDeltas(input, current)
    if (input.kind === 'reconcile' && !input.note.trim()) throw new Error('Enter a reason for the count correction.')
    if (input.kind === 'outflow' || input.kind === 'transfer') {
      const available = await getCashMovementBalances(profile, date, now, req, shift)
      if (available && cashMovementExceedsBalance(balances, available)) {
        throw new Error('The amount exceeds the available balance.')
      }
    }
    return req.payload.create({
      collection: 'cash-ledger', req, depth: 0,
      data: {
        ...balances, id: input.id, kind: input.kind, note: input.note, effectiveAt, shiftOverride,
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
      if (movement.kind === 'refund' && movement.source?.startsWith('refund:')) {
        await req.payload.update({
          collection: 'cash-ledger', req, depth: 0, data: { shiftOverride: shift },
          where: { source: { equals: `refundVat:${movement.source.slice('refund:'.length)}` } },
        })
      }
    }
    return { status: 'saved' as const }
  })
}

export async function getCashMovementBalances(
  market: MarketProfile, date: string, now = new Date(), req?: CashRequest, shift?: CashWorkShift,
): Promise<CashBalances | null> {
  return (await getCashMovementContext(market, date, now, req, shift)).available
}

export async function getCashMovementContext(
  market: MarketProfile, date: string, now: Date, req?: CashRequest, shift?: CashWorkShift,
) {
  const report = await getCashReport({ period: 'custom', startDate: date, endDate: date }, market, 1, now, req, shift)
  if (shift && report.view.shift !== shift) throw new Error('This date has no saved Morning and Evening split.')
  const closing = report.balances?.closing ?? null
  const dayClosing = report.dayClosing
  if (!shift || !closing || !dayClosing) return { report, available: closing }

  // An outflow from an earlier shift also has to fit the balance after later activity.
  return {
    report,
    available: {
      cashMinor: Math.min(closing.cashMinor, dayClosing.cashMinor),
      bankMinor: Math.min(closing.bankMinor, dayClosing.bankMinor),
    },
  }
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
  // Use the full day, including postings outside the current history page.
  const profitWindow = view.shift === 'total' ? undefined : {
    range,
    postingTimes: new Map(storedRows.flatMap((row) =>
      row.effectiveAt >= dayStart && row.activeSource && (row.kind === 'payment' || row.kind === 'expense')
        ? [[row.activeSource, rangeTime(row)] as const] : [])),
  }
  const openings = docs.filter(({ kind }) => kind === 'opening')
    .map((row) => snapshot && row.updatedAt > snapshot.recordedThrough ? originalOpeningAmounts(row) : row)
  const usesVat = market.taxMode === 'saudiVat'
  const paymentSources = await getPaymentSources(payload, usesVat ? storedRows : rowsInRange(storedRows, selected, rangeTime), req)
  const through = usesVat
    ? await reportLedgerExcludingSalesVat(payload, storedRows, paymentSources, initial, openings, market, req)
    : storedRows
  const periodRows = rowsInRange(through, range, rangeTime)
  const inactive = new Set<string>()
  for (const { amounts, row, entries, outsideMinor } of groupCashMovements(periodRows)) {
    if (row.source && /^(payment|stockPurchase|expense):/.test(row.source) &&
        !amounts.cashMinor && !amounts.bankMinor && !outsideMinor && entries.some((entry) => entry.kind === 'correction')) {
      for (const entry of entries) inactive.add(entry.id)
    }
  }
  const rows = periodRows.filter(({ id }) => !inactive.has(id))
  const activity = summarizeCashActivity(rows, paymentSources)
  const { opening, daily } = cashOpeningOnDay(initial, openings, market, date)
  const balanceRange = daily && view.shift === 'total' ? { ...range, start: dayStart } : range
  const reportOpening = opening && openingForFullDay(opening, through, dayStart, date, market)
  const balancesFor = (period: BusinessReportRange) =>
    reportOpening && summarizeCash(reportOpening, through, period, now, paymentSources, rangeTime)
  const moneyOut = summarizeMoneyOut(rows, paymentSources)
  const physicalOpening = opening && openingForFullDay(opening, storedRows, dayStart, date, market)
  const physicalFor = (period: BusinessReportRange) =>
    physicalOpening && summarizeCash(physicalOpening, storedRows, period, now, paymentSources, rangeTime)
  const physical = physicalFor(balanceRange)
  const physicalDay = view.shift === 'total' && singleDay ? physical : physicalFor({ ...selected, start: dayStart })
  const balances = balancesFor(balanceRange)
  const dayBalances = view.shift !== 'total' || (balances && balanceRange.start !== dayStart)
    ? balancesFor({ ...selected, start: dayStart })
    : balances
  // Evening opens with the physical handover. Keep Morning's withdrawals available for the business view.
  const openingOwnerPickup = view.shift === 'evening' && dayBalances && balances ? {
    cashMinor: dayBalances.breakdown.ownerPickup.cashMinor - balances.breakdown.ownerPickup.cashMinor,
    bankMinor: dayBalances.breakdown.ownerPickup.bankMinor - balances.breakdown.ownerPickup.bankMinor,
  } : emptyOpening
  function summarizeShift(shift: 'morning' | 'evening', priorPickup?: CashBalances) {
    if (view.shift === shift) return shiftSummary(balances, activity, openingOwnerPickup)
    const period = cashShiftRange(shift, selected, handoverAt)
    const shiftBalances = balancesFor(period)
    const shiftActivity = shiftBalances ?? summarizeCashActivity(rowsInRange(through, period, rangeTime), paymentSources)
    return shiftSummary(shiftBalances, shiftActivity, shiftBalances ? priorPickup : undefined)
  }
  const morning = view.day
    ? handoverAt ? summarizeShift('morning') : shiftSummary(balances, activity)
    : null
  const shiftSummaries = morning ? {
    morning,
    evening: handoverAt ? summarizeShift('evening', morning.closing ? morning.ownerPickup : undefined) : null,
  } : null
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize))
  const page = requestedPage === 'all' ? 1 : Math.min(Math.max(1, requestedPage), totalPages)
  const historyPage = requestedPage === 'all' ? rows : rows.slice((page - 1) * pageSize, page * pageSize)
  const refundIds = historyPage.flatMap(({ source }) => source?.startsWith('refund:') ? [source.slice('refund:'.length)] : [])
  const refunds = new Map<string, { noteId: string; invoiceId: string }>()
  for (let offset = 0; offset < refundIds.length; offset += 150) {
    const { docs } = await payload.find({
      collection: 'invoice-refunds', req, depth: 1, pagination: false,
      select: { note: true }, populate: { 'invoice-credit-notes': { invoice: true } },
      where: { id: { in: refundIds.slice(offset, offset + 150) } },
    })
    for (const { id, note } of docs) {
      if (typeof note !== 'string') refunds.set(`refund:${id}`, { noteId: note.id, invoiceId: moneyRelationId(note.invoice)! })
    }
  }
  const history = historyPage.map((row) => ({
    ...row,
    payment: paymentSources.get(row.source ?? ''),
    creditNoteId: refunds.get(row.source ?? '')?.noteId,
    invoiceId: refunds.get(row.source ?? '')?.invoiceId ?? receiptInvoiceId(row.source, paymentSources),
    shift: handoverAt ? (rangeTime(row) < handoverAt ? 'morning' : 'evening') as CashWorkShift : null,
    canChangeShift: Boolean(handoverAt && handoverAt > dayStart) && cashMovementCanChangeShift(row),
    stockPurchasePayment: Boolean(row.source?.startsWith('stockPurchase:') ||
      paymentSources.get(row.source ?? '')?.kind === 'stockPurchasesPaid'),
  }))
  return {
    view,
    profitWindow,
    shiftSummaries,
    moneyOut,
    physical: physical ? {
      opening: physical.carried, closing: physical.closing, moneyIn: physical.moneyIn, moneyOut: physical.moneyOut,
    } : null,
    physicalDayClosing: physicalDay?.closing ?? null,
    dayClosing: dayBalances?.closing ?? null,
    openingOwnerPickup,
    startedAt: initial?.effectiveAt ?? null,
    singleDay,
    openingEditor: { date, balances: dayBalances?.carried ?? emptyOpening },
    balances: balances ? { carried: balances.carried, closing: balances.closing,
      moneyIn: balances.moneyIn, moneyOut: balances.moneyOut, breakdown: balances.breakdown,
      current: !(view.shift === 'morning' && handoverAt) && (!range.end || range.end >= now.toISOString()) } : null,
    activity: { ...activity, history, page, totalPages,
      includesBeforeOpening: Boolean(balances && reportOpening && rows.some(({ effectiveAt }) => effectiveAt < reportOpening.effectiveAt)) },
  }
}

export type CashReport = Awaited<ReturnType<typeof getCashReport>>

export async function getExpenseCashLinks(market: MarketProfile, match?: {
  date: string
  method: 'cash' | 'bank' | 'other'
  amountMinor: number
}) {
  const payload = await getPayload({ config })
  const matchingPayment = match && {
    countryCode: { equals: market.countryCode },
    effectiveAt: {
      greater_than_equal: dateInputToISOString(match.date, market),
      less_than: dateInputToISOString(shiftCalendarDate(match.date, 1), market),
    },
    ...(match.method === 'bank' ? { bankMinor: { equals: -match.amountMinor } } : { bankMinor: { equals: 0 } }),
  }
  const [{ docs }, { docs: linkedExpenses }] = await Promise.all([
    payload.find({
      collection: 'cash-ledger', depth: 0, pagination: false, sort: '-effectiveAt',
      where: { kind: { equals: 'payment' }, activeSource: { exists: true }, ...matchingPayment },
    }),
    payload.find({
      collection: 'expenses', depth: 0, pagination: false, select: { cashPayment: true },
      where: { cashPayment: { exists: true } },
    }),
  ])
  const claims = new Map(linkedExpenses.map(({ id, cashPayment }) => [cashPayment, id]))
  const sources = await getPaymentSources(payload, docs)
  return docs.filter(({ cashMinor, bankMinor, outsideMinor, activeSource }) => {
    const kind = sources.get(activeSource ?? '')?.kind
    const amount = -(cashMinor + bankMinor + (outsideMinor ?? 0))
    return amount > 0 && kind !== 'stockPurchasesPaid' && (!match ||
      (kind === 'moneyPaidToPeople' && amount === match.amountMinor && sources.get(activeSource ?? '')?.method === match.method))
  })
    .map(({ activeSource, cashMinor, bankMinor, outsideMinor, note, effectiveAt }) => {
      const id = activeSource!.slice('payment:'.length)
      return {
        id, claimedBy: claims.get(id),
        method: sources.get(activeSource!)?.method ?? (cashMinor < 0 ? 'cash' as const : 'bank' as const),
        registerMinor: -cashMinor,
        amountMinor: -(cashMinor + bankMinor + (outsideMinor ?? 0)),
        date: toMarketDateInput(effectiveAt, market),
        label: note || '',
      }
    })
}

export type ExpenseCashLink = Awaited<ReturnType<typeof getExpenseCashLinks>>[number]
