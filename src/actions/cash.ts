'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import type { ActionResult } from '@/actions/products'
import { cashAccountSchema, cashAmountSchema, cashClosingReviewSchema, cashClosingSchema, cashMovementSchema, cashMovementShiftSchema, cashWorkShiftSchema, dailyCashOpeningSchema, salePaymentCorrectionSchema, type CashClosingReviewInput, type CashClosingInput, type CashOpeningInput, type CashMovementInput, type CashMovementShiftInput, type CashMovementPreview, type DailyCashOpeningInput, type SalePaymentCorrectionInput } from '@/lib/cash'
import { cashClosingConfirmedBalances } from '@/lib/cash-closing-review'
import type { CashWorkShift } from '@/lib/cash-shifts'
import { cashBalanceSectionTotals } from '@/lib/cash-summary-view'
import { todayDateInput } from '@/lib/calendar'
import { requirePosAccess } from '@/lib/require-pos-access'
import { closeCashDay, confirmCashClosingReview, getCashClosingForReport, getPreviousClosingCash } from '@/services/cash-closing'
import { changeCashMovementShift, getCashMovementContext, recordCashMovement, saveDailyCashOpening, startCashTracking, startEveningShift } from '@/services/cash-report'
import { classifyCashSales, confirmBankReceipt, correctSalePaymentMethod } from '@/services/cash-sale-review'
import { confirmFunding, fundingReviewSchema } from '@/services/funding-review'
import { getMarketContext } from '@/services/settings'

const openingSchema = z.object({
  bankMinor: cashAmountSchema, cashMinor: cashAmountSchema.nonnegative(),
  basis: z.enum(['startOfDay', 'countNow']),
})

function errorMessage(error: unknown) {
  return { ok: false as const, error: error instanceof Error ? error.message : 'Unable to save cash activity.' }
}

export async function startEveningShiftAction(date: string): Promise<ActionResult> {
  await requirePosAccess('/reports/cash')
  const parsed = z.iso.date().safeParse(date)
  if (!parsed.success) return { ok: false, error: 'Choose a valid business date.' }
  try {
    await startEveningShift(parsed.data)
    revalidatePath('/reports/cash')
    return { ok: true }
  } catch (error) {
    return errorMessage(error)
  }
}

export async function startCashTrackingAction(input: CashOpeningInput): Promise<ActionResult> {
  await requirePosAccess('/reports/cash')
  const parsed = openingSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Enter valid starting balances.' }
  try {
    await startCashTracking(parsed.data)
    revalidatePath('/checkout')
    revalidatePath('/service-board')
    revalidatePath('/expenses')
    revalidatePath('/reports/cash')
    return { ok: true }
  } catch (error) {
    return errorMessage(error)
  }
}

export async function saveDailyCashOpeningAction(input: DailyCashOpeningInput): Promise<ActionResult> {
  await requirePosAccess('/reports/cash')
  const parsed = dailyCashOpeningSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Enter valid opening balances.' }
  try {
    await saveDailyCashOpening(parsed.data)
    revalidatePath('/reports/cash')
    return { ok: true }
  } catch (error) {
    return errorMessage(error)
  }
}

export async function getCashMovementPreviewAction(date: string, shift?: CashWorkShift): Promise<ActionResult<CashMovementPreview>> {
  await requirePosAccess('/reports/cash')
  if (shift !== undefined && !cashWorkShiftSchema.safeParse(shift).success) return { ok: false, error: 'Choose a valid shift.' }
  try {
    const { profile } = await getMarketContext()
    const now = new Date()
    if (!z.iso.date().safeParse(date).success || date > todayDateInput(profile, now)) {
      return { ok: false, error: 'Choose today or an earlier date.' }
    }
    const { report, available } = await getCashMovementContext(profile, date, now, undefined, shift)
    if (shift !== 'evening') return { ok: true, data: { available } }

    const filter = { period: 'custom', startDate: date, endDate: date } as const
    const closing = (await getCashClosingForReport(filter, profile, now, report.dayClosing, report.physicalDayClosing))?.closing
    const closingReserve = closing?.nextDayCashMinor != null && report.shiftSummaries?.morning.closing
      ? { change: closing.nextDayCashMinor - report.openingEditor.balances.cashMinor, confirmed: cashClosingConfirmedBalances(closing) }
      : undefined
    return { ok: true, data: { available, eveningOnly: cashBalanceSectionTotals(report).total, closingReserve } }
  } catch (error) {
    return errorMessage(error)
  }
}

export async function getPreviousClosingCashAction(date: string): Promise<ActionResult<number | null>> {
  await requirePosAccess('/reports/cash')
  try {
    const { profile } = await getMarketContext()
    if (!z.iso.date().safeParse(date).success || date > todayDateInput(profile)) {
      return { ok: false, error: 'Choose today or an earlier date.' }
    }
    return { ok: true, data: await getPreviousClosingCash(date, profile) }
  } catch (error) {
    return errorMessage(error)
  }
}

export async function recordCashMovementAction(input: CashMovementInput): Promise<ActionResult> {
  await requirePosAccess('/reports/cash')
  const parsed = cashMovementSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Check the amount, date, and account.' }
  try {
    await recordCashMovement(parsed.data)
    revalidatePath('/reports/cash')
    return { ok: true }
  } catch (error) {
    return errorMessage(error)
  }
}

export async function changeCashMovementShiftAction(input: CashMovementShiftInput) {
  await requirePosAccess('/reports/cash')
  const parsed = cashMovementShiftSchema.safeParse(input)
  if (!parsed.success) return { status: 'unavailable' as const }
  try {
    const result = await changeCashMovementShift(parsed.data)
    if (result.status === 'saved') revalidatePath('/reports/cash')
    return result
  } catch (error) {
    console.error('Could not change the cash movement shift.', error)
    return { status: 'failed' as const }
  }
}

export async function closeCashDayAction(input: CashClosingInput) {
  await requirePosAccess('/reports/cash')
  const parsed = cashClosingSchema.safeParse(input)
  if (!parsed.success) return { status: 'invalid' as const }
  try {
    const result = await closeCashDay(parsed.data)
    if (result.status === 'saved' || result.status === 'alreadyClosed') revalidatePath('/reports/cash')
    return result
  } catch (error) {
    console.error('Could not save the cash closing.', error)
    return { status: 'failed' as const }
  }
}

export async function confirmCashClosingReviewAction(input: CashClosingReviewInput) {
  await requirePosAccess('/reports/cash')
  const parsed = cashClosingReviewSchema.safeParse(input)
  if (!parsed.success) return { status: 'invalid' as const }
  try {
    const result = await confirmCashClosingReview(parsed.data)
    if (result.status === 'saved') revalidatePath('/reports/cash')
    return result
  } catch (error) {
    console.error('Could not confirm the cash closing review.', error)
    return { status: 'failed' as const }
  }
}

export async function classifyCashSalesAction(input: { invoiceIds: string[]; account: 'cash' | 'bank' }): Promise<ActionResult> {
  await requirePosAccess('/reports/cash')
  const parsed = z.object({ invoiceIds: z.array(z.uuid()).min(1).max(200), account: cashAccountSchema }).safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Select the sales and choose Cash or Bank.' }
  try {
    await classifyCashSales(parsed.data.invoiceIds, parsed.data.account)
    revalidatePath('/invoices')
    revalidatePath('/reports/cash')
    return { ok: true }
  } catch (error) {
    return errorMessage(error)
  }
}

export async function confirmBankReceiptAction(input: { invoiceId: string; date: string; amountMinor: number; requestId?: string }): Promise<ActionResult> {
  await requirePosAccess('/reports/cash')
  const parsed = z.object({ invoiceId: z.uuid(), date: z.iso.date(), amountMinor: cashAmountSchema.positive(), requestId: z.uuid().optional() }).safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Enter a valid receipt date and amount.' }
  try {
    const { invoiceId, date, amountMinor, requestId } = parsed.data
    await confirmBankReceipt(invoiceId, date, amountMinor, requestId)
    revalidatePath('/reports/cash')
    revalidatePath('/invoices')
    revalidatePath(`/invoices/${invoiceId}`)
    revalidatePath('/service-board')
    return { ok: true }
  } catch (error) {
    return errorMessage(error)
  }
}

export async function correctSalePaymentMethodAction(input: SalePaymentCorrectionInput): Promise<ActionResult> {
  await requirePosAccess()
  const parsed = salePaymentCorrectionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Select Cash or Bank for this invoice.' }
  try {
    await correctSalePaymentMethod(parsed.data)
    revalidatePath('/invoices')
    revalidatePath(`/invoices/${parsed.data.invoiceId}`)
    revalidatePath('/reports/cash')
    revalidatePath('/reports/cash/print')
    return { ok: true }
  } catch (error) {
    return errorMessage(error)
  }
}


export async function confirmFundingAction(input: z.infer<typeof fundingReviewSchema>): Promise<ActionResult> {
  await requirePosAccess('/reports/cash')
  try {
    await confirmFunding(input)
    revalidatePath('/reports')
    revalidatePath('/reports/cash')
    revalidatePath('/money', 'layout')
    revalidatePath('/expenses')
    revalidatePath('/stock', 'layout')
    revalidatePath('/')
    return { ok: true }
  } catch (error) {
    return errorMessage(error)
  }
}
