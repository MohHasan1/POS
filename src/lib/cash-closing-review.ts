import type { CashBalances } from '@/lib/cash'
import type { CashClosing } from '@/payload-types'

export type CashClosingReview = {
  expected: CashBalances
  confirmed: CashBalances
}

export function cashClosingReviewRevision(closing: CashClosing) {
  const originalRevision = closing.lastEditRequestId ?? closing.requestId
  return closing.review?.requestId ? `${originalRevision}:${closing.review.requestId}` : originalRevision
}

export function savedCashClosingReview(closing: CashClosing) {
  const review = closing.review
  if (!review?.confirmedAt || review.expectedCashMinor == null || review.expectedBankMinor == null ||
      review.actualCashMinor == null || review.actualBankMinor == null) return null

  return {
    confirmedAt: review.confirmedAt,
    expected: { cashMinor: review.expectedCashMinor, bankMinor: review.expectedBankMinor },
    confirmed: { cashMinor: review.actualCashMinor, bankMinor: review.actualBankMinor },
    note: review.note,
  }
}

export function cashClosingConfirmedBalances(closing: CashClosing): CashBalances {
  return savedCashClosingReview(closing)?.confirmed ?? {
    cashMinor: closing.actualCashMinor - closing.ownerPickupMinor,
    bankMinor: (closing.actualBankMinor ?? closing.expectedBankMinor ?? 0) - (closing.bankPickupMinor ?? 0),
  }
}
