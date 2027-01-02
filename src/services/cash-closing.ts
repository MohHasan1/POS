import config from '@payload-config'
import { randomUUID } from 'node:crypto'
import { getPayload } from 'payload'

import { resolveBusinessReportPeriod } from '@/lib/business-report-periods'
import type { BusinessReportFilter } from '@/lib/business-report-types'
import { dateInputToISOString, getPeriodBounds, todayDateInput, toMarketDateInput } from '@/lib/calendar'
import { cashClosingReviewSchema, cashClosingSchema, type CashBalances, type CashClosingInput, type CashClosingReviewInput } from '@/lib/cash'
import { cashClosingConfirmedBalances, cashClosingReviewRevision, type CashClosingReview } from '@/lib/cash-closing-review'
import type { MarketProfile } from '@/lib/market'
import type { CashClosing } from '@/payload-types'

import { cashClosingMovementSources, saveClosingMovements, saveNextDayOpening } from './cash-closing-ledger'
import type { CashRequest } from './cash-postings'
import { cashTransaction, getCashMovementBalances, getCashReport } from './cash-report'
import { marketContextFromSettings } from './settings'

function closingId(market: MarketProfile, businessDate: string) {
  return `${market.countryCode}:${businessDate}`
}

function closingFilter(businessDate: string) {
  return { period: 'custom', startDate: businessDate, endDate: businessDate } as const
}

function closingTimeForDay(market: MarketProfile, day: Date, now: Date) {
  const { nextDayStart } = getPeriodBounds(market, day)
  return new Date(Math.min(now.getTime(), nextDayStart.getTime() - 1))
}

async function readCashClosing(payload: CashRequest['payload'], id: string, req?: CashRequest) {
  const options = { collection: 'cash-closings' as const, depth: 0, disableErrors: true, req } as const
  return await payload.findByID({ ...options, id: `${id}:net` }) ?? payload.findByID({ ...options, id })
}

async function closingForDisplay(closing: CashClosing, market: MarketProfile, req?: CashRequest) {
  const legacyVat = market.taxMode === 'saudiVat' && !closing.physicalCount && !closing.id.endsWith(':net') && !closing.lastEditRequestId
  if (!legacyVat && closing.expectedBankMinor != null) return closing

  const { businessDate, closedAt, id } = closing
  const report = await getCashReport(closingFilter(businessDate), market, 'all', new Date(closedAt), req, undefined, {
    recordedThrough: closing.lastEditRequestId ? closing.updatedAt : closing.createdAt,
    closingSources: cashClosingMovementSources(closingId(market, businessDate)),
  })
  const end = (closing.physicalCount ? report.physicalDayClosing : report.balances?.closing) ?? report.activity.net
  if (!legacyVat) return { ...closing, expectedBankMinor: end.bankMinor }

  const reconcile = report.activity.history.find(({ source }) => source === `reconcile:close:${id}`)
  const pickup = report.activity.history.find(({ source }) => source === `ownerPickup:close:${id}`)
  const actualCashMinor = end.cashMinor - (pickup?.cashMinor ?? 0)
  const actualBankMinor = end.bankMinor - (pickup?.bankMinor ?? 0)
  return {
    ...closing, actualCashMinor,
    expectedCashMinor: actualCashMinor - (reconcile?.cashMinor ?? 0),
    ownerPickupMinor: -(pickup?.cashMinor ?? 0),
    expectedBankMinor: actualBankMinor - (reconcile?.bankMinor ?? 0),
    ...(closing.actualBankMinor != null && { actualBankMinor, bankPickupMinor: -(pickup?.bankMinor ?? 0) }),
  }
}

async function balancesBeforeClosing(req: CashRequest, market: MarketProfile, closing: CashClosing) {
  const { businessDate, closedAt } = closing
  const dayId = closingId(market, businessDate)
  const report = await getCashReport(closingFilter(businessDate), market, 'all', new Date(closedAt), req)
  const balances = { ...(closing.physicalCount ? report.physicalDayClosing : report.dayClosing) ?? report.activity.net }
  const sources = new Set(cashClosingMovementSources(dayId))
  if (closing.physicalCount) {
    // The report history excludes VAT, so reverse the original postings for a legacy count.
    const { docs } = await req.payload.find({
      collection: 'cash-ledger', req, depth: 0, pagination: false, where: { source: { in: [...sources] } },
    })
    for (const row of docs) {
      balances.cashMinor -= row.cashMinor
      balances.bankMinor -= row.bankMinor
    }
    return balances
  }
  for (const row of report.activity.history) {
    if (!row.source || !sources.has(row.source)) continue
    balances.cashMinor -= row.cashMinor
    balances.bankMinor -= row.bankMinor
  }
  return balances
}

export async function reconcileClosingAfterReceiptChange<T>(
  req: CashRequest, market: MarketProfile, effectiveAt: string, changeReceipt: () => Promise<T>,
) {
  const dayId = closingId(market, toMarketDateInput(effectiveAt, market))
  const closing = await readCashClosing(req.payload, dayId, req)
  if (!closing || effectiveAt > closing.closedAt) return changeReceipt()

  const previous = await closingForDisplay(closing, market, req)
  const before = await balancesBeforeClosing(req, market, closing)
  const result = await changeReceipt()
  const after = await balancesBeforeClosing(req, market, closing)
  if (before.cashMinor === after.cashMinor && before.bankMinor === after.bankMinor) return result

  const expectedCashMinor = previous.expectedCashMinor + after.cashMinor - before.cashMinor
  const expectedBankMinor = (previous.expectedBankMinor ?? before.bankMinor) + after.bankMinor - before.bankMinor
  const { actualCashMinor, actualBankMinor, ownerPickupMinor, bankPickupMinor, note } = previous
  await req.payload.update({
    collection: 'cash-closings', id: closing.id, req, depth: 0,
    data: { expectedCashMinor, expectedBankMinor, actualCashMinor, actualBankMinor, ownerPickupMinor, bankPickupMinor, lastEditRequestId: randomUUID() },
  })
  await saveClosingMovements(req, market, dayId, closing.closedAt, [
    { kind: 'reconcile', cashMinor: actualCashMinor - expectedCashMinor,
      bankMinor: actualBankMinor == null ? 0 : actualBankMinor - expectedBankMinor, note: note ?? undefined },
    { kind: 'ownerPickup', personalWithdrawal: previous?.personalWithdrawal, cashMinor: -ownerPickupMinor, bankMinor: -(bankPickupMinor ?? 0) },
  ], true, !!closing.physicalCount)
  return result
}

export async function getCashClosingForReport(
  filter: BusinessReportFilter, market: MarketProfile, now: Date, currentBalances?: CashBalances | null, physicalBalances?: CashBalances | null,
) {
  if (filter.period !== 'today' && filter.period !== 'yesterday' && filter.period !== 'custom') return null
  const { start, end } = resolveBusinessReportPeriod(filter, market, now).selected
  if (!start || !end) return null
  const businessDate = toMarketDateInput(start, market)
  if (filter.period === 'custom' && toMarketDateInput(new Date(Date.parse(end) - 1), market) !== businessDate) return null

  const payload = await getPayload({ config })
  const rawClosing = await readCashClosing(payload, closingId(market, businessDate))
  if (!rawClosing) return { businessDate, closing: null, needsReview: null }

  const current = rawClosing.physicalCount ? physicalBalances : currentBalances
  const [closing, expected] = await Promise.all([
    closingForDisplay(rawClosing, market),
    current === undefined ? closingBalances(market, businessDate, now, rawClosing.physicalCount) : current,
  ])
  const confirmed = cashClosingConfirmedBalances(closing)
  const needsReview: CashClosingReview | null = expected &&
    (expected.cashMinor !== confirmed.cashMinor || expected.bankMinor !== confirmed.bankMinor)
    ? { expected, confirmed } : null
  return { businessDate, closing, needsReview }
}

export type CashClosingReport = NonNullable<Awaited<ReturnType<typeof getCashClosingForReport>>>

export async function getPreviousClosingCash(date: string, market: MarketProfile) {
  const previousDate = toMarketDateInput(new Date(Date.parse(dateInputToISOString(date, market)) - 1), market)
  const payload = await getPayload({ config })
  const closing = await readCashClosing(payload, closingId(market, previousDate))
  if (!closing) return null
  return closing.nextDayCashMinor ?? Math.max(0, cashClosingConfirmedBalances(await closingForDisplay(closing, market)).cashMinor)
}

async function closingBalances(market: MarketProfile, day: string, now: Date, physical?: boolean | null, req?: CashRequest) {
  if (!physical) return getCashMovementBalances(market, day, now, req)
  return (await getCashReport(closingFilter(day), market, 1, now, req)).physicalDayClosing
}

export async function confirmCashClosingReview(input: CashClosingReviewInput, nowOverride?: Date) {
  const {
    businessDate, requestId, revision, expectedCashMinor, expectedBankMinor,
    actualCashMinor, actualBankMinor, nextDayCashMinor, note,
  } = cashClosingReviewSchema.parse(input)

  return cashTransaction(async (req) => {
    const { profile } = marketContextFromSettings(await req.payload.findGlobal({ slug: 'shop-settings', req, depth: 0 }))
    const dayId = closingId(profile, businessDate)
    const closing = await readCashClosing(req.payload, dayId, req)
    if (!closing) return { status: 'closingChanged' as const }
    if (closing.review?.requestId === requestId) return { status: 'saved' as const }
    if (revision !== cashClosingReviewRevision(closing)) return { status: 'closingChanged' as const }

    const now = nowOverride ?? new Date()
    const closedAt = new Date(closing.closedAt)
    if (now < closedAt) return { status: 'closingChanged' as const }
    const balances = await closingBalances(profile, businessDate, now, closing.physicalCount, req)
    if (!balances) return { status: 'notTracking' as const }
    if (balances.cashMinor !== expectedCashMinor || balances.bankMinor !== expectedBankMinor) {
      return { status: 'drawerChanged' as const, balances }
    }

    const cashMinor = actualCashMinor - expectedCashMinor
    const bankMinor = actualBankMinor - expectedBankMinor
    if ((cashMinor || bankMinor) && !note) return { status: 'reasonRequired' as const }
    if ((nextDayCashMinor ?? closing.nextDayCashMinor ?? 0) > actualCashMinor) return { status: 'invalid' as const }
    await saveNextDayOpening(req, profile, closedAt, nextDayCashMinor, closing)

    if (cashMinor || bankMinor) {
      // A historical recount belongs to the day being reviewed, after that day's activity.
      const effectiveAt = closingTimeForDay(profile, closedAt, now).toISOString()
      await req.payload.create({ collection: 'cash-ledger', req, depth: 0, data: {
        id: requestId, kind: 'reconcile', effectiveAt, cashMinor, bankMinor, note,
        source: `reconcile:${closing.physicalCount ? 'review' : 'net:review'}:${dayId}:${requestId}`,
        countryCode: profile.countryCode, currencyCode: profile.currencyCode,
      } })
    }
    await req.payload.update({ collection: 'cash-closings', req, depth: 0, id: closing.id, data: {
      nextDayCashMinor: nextDayCashMinor ?? closing.nextDayCashMinor,
      review: { requestId, confirmedAt: now.toISOString(), expectedCashMinor, expectedBankMinor, actualCashMinor, actualBankMinor, note },
    } })
    return { status: 'saved' as const }
  })
}

export async function closeCashDay(input: CashClosingInput, nowOverride?: Date) {
  const {
    businessDate, requestId, revision, expectedCashMinor, actualCashMinor, ownerPickupMinor, nextDayCashMinor,
    expectedBankMinor, actualBankMinor, bankPickupMinor, note, personalWithdrawal,
  } = cashClosingSchema.parse(input)

  return cashTransaction(async (req) => {
    const settings = await req.payload.findGlobal({ slug: 'shop-settings', req, depth: 0 })
    const { profile } = marketContextFromSettings(settings)
    const dayId = closingId(profile, businessDate)
    const existing = await readCashClosing(req.payload, dayId, req)

    if (revision) {
      if (!existing) return { status: 'closingChanged' as const }
      if (existing.lastEditRequestId === requestId) return { status: 'saved' as const }
      if (revision !== cashClosingReviewRevision(existing)) return { status: 'closingChanged' as const }
    } else if (existing) {
      return existing.requestId === requestId ? { status: 'saved' as const } : { status: 'alreadyClosed' as const }
    }

    const now = nowOverride ?? new Date()
    const today = todayDateInput(profile, now)
    if (!existing && businessDate > today) return { status: 'dayChanged' as const }
    const closedAt = existing ? new Date(existing.closedAt)
      : closingTimeForDay(profile, new Date(dateInputToISOString(businessDate, profile)), now)
    const previous = existing && await closingForDisplay(existing, profile, req)
    const balances = previous
      ? { cashMinor: previous.expectedCashMinor, bankMinor: previous.expectedBankMinor ?? 0 }
      : await closingBalances(profile, businessDate, closedAt, false, req)
    if (!balances) return { status: 'notTracking' as const }
    if (balances.cashMinor !== expectedCashMinor || (expectedBankMinor !== undefined && balances.bankMinor !== expectedBankMinor)) {
      return { status: 'drawerChanged' as const, balances }
    }

    const cashDifference = actualCashMinor - expectedCashMinor
    const bankDifference = actualBankMinor === undefined ? 0 : actualBankMinor - balances.bankMinor
    const retainedCash = nextDayCashMinor ?? existing?.nextDayCashMinor ?? null
    if (existing?.review?.requestId ? nextDayCashMinor !== undefined : ownerPickupMinor + (retainedCash ?? 0) > actualCashMinor) {
      return { status: 'invalid' as const }
    }
    if ((cashDifference || bankDifference) && !note) return { status: 'reasonRequired' as const }
    const openingSaved = await saveNextDayOpening(req, profile, closedAt, nextDayCashMinor, existing)
    // A missed closing can be saved after the next day's opening has already been entered.
    if (!openingSaved && businessDate === today) return { status: 'openingAlreadySet' as const }

    const data = {
      physicalCount: existing?.physicalCount ?? false,
      personalWithdrawal: personalWithdrawal ?? existing?.personalWithdrawal,
      note, expectedCashMinor, actualCashMinor, ownerPickupMinor,
      expectedBankMinor: balances.bankMinor, actualBankMinor: actualBankMinor ?? null, bankPickupMinor: bankPickupMinor ?? null,
      nextDayCashMinor: retainedCash,
    }
    if (existing) {
      await req.payload.update({
        collection: 'cash-closings', req, id: existing.id, depth: 0,
        data: { ...data, lastEditRequestId: requestId },
      })
    } else {
      const { countryCode, currencyCode, timeZone } = profile
      await req.payload.create({
        collection: 'cash-closings', req, depth: 0,
        data: { ...data, id: `${dayId}:net`, businessDate, requestId, closedAt: closedAt.toISOString(), countryCode, currencyCode, timeZone },
      })
    }

    await saveClosingMovements(req, profile, dayId, closedAt.toISOString(), [
      { kind: 'reconcile', cashMinor: cashDifference, bankMinor: bankDifference, note },
      { kind: 'ownerPickup', personalWithdrawal: data.personalWithdrawal, cashMinor: -ownerPickupMinor, bankMinor: -(bankPickupMinor ?? 0) },
    ], Boolean(existing), data.physicalCount)
    return { status: 'saved' as const }
  })
}
