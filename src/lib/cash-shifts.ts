import type { BusinessReportRange } from './business-report-types'
import type { CashBalances } from './cash'

export type CashShift = 'total' | 'morning' | 'evening'

export type CashShiftSummary = {
  opening: CashBalances | null
  moneyIn: CashBalances
  moneyOut: CashBalances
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
