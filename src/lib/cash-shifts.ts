import type { BusinessReportRange } from './business-report-types'
import type { CashBalances } from './cash'
import type { CashLedger } from '@/payload-types'

export const cashWorkShifts = ['morning', 'evening'] as const
export type CashWorkShift = (typeof cashWorkShifts)[number]
export type CashShift = 'total' | CashWorkShift
export type CashProfitWindow = {
  range: BusinessReportRange
  postingTimes: ReadonlyMap<string, string>
}

export function cashMovementShift(row: Pick<CashLedger, 'effectiveAt' | 'shiftOverride'>, handoverAt: string): CashWorkShift {
  return row.shiftOverride ?? (row.effectiveAt < handoverAt ? 'morning' : 'evening')
}

export function cashMovementCanChangeShift(row: CashLedger) {
  const eligible = row.kind === 'expense' || row.kind === 'payment' || row.kind === 'payroll' || row.kind === 'outflow' || row.kind === 'refund'
  const moneyOut = row.cashMinor <= 0 && row.bankMinor <= 0 && (row.cashMinor < 0 || row.bankMinor < 0 || (row.outsideMinor ?? 0) < 0)
  const current = !row.source || row.activeSource === row.source || (row.kind === 'outflow' && row.source.startsWith('outflow:'))
  return eligible && moneyOut && current
}

export type CashShiftSummary = {
  opening: CashBalances | null
  openingOwnerPickup: CashBalances
  moneyIn: CashBalances
  moneyOut: CashBalances
  moneyAdded: CashBalances
  ownerPickup: CashBalances
  closing: CashBalances | null
}

export function cashShiftFilter(value?: string): CashShift {
  return value === 'morning' || value === 'evening' ? value : 'total'
}

export function cashShiftRange(shift: CashShift, range: BusinessReportRange, handoverAt: string | null) {
  if (!handoverAt || shift === 'total') return range
  return shift === 'morning' ? { ...range, end: handoverAt } : { ...range, start: handoverAt }
}

export function cashShiftView(
  requested: CashShift,
  day: string | null,
  today: string,
  handoverAt: string | null,
  range: BusinessReportRange,
) {
  const available = day === today || Boolean(handoverAt)
  let shift: CashShift = 'total'
  if (available && requested === 'morning') shift = 'morning'
  if (handoverAt && requested === 'evening') shift = 'evening'

  return {
    shift, day, handoverAt, available,
    canStartEvening: day === today && !handoverAt,
    range: cashShiftRange(shift, range, handoverAt),
  }
}
