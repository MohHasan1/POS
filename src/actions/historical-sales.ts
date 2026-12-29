'use server'

import { requirePosAccess } from '@/lib/require-pos-access'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import type { ActionResult } from './products'
import { dateInputToISOString, todayDateInput } from '@/lib/calendar'
import { cashAccountSchema } from '@/lib/cash'
import type { SaleDateChange } from '@/lib/historical-sale-date'
import { maxInvoiceNumberLength, type SaleNumberChange } from '@/lib/invoice-number'
import { getDictionary } from '@/lib/localization'
import { marketSupports } from '@/lib/market'
import { saleSettlementSchema } from '@/lib/sale-settlement-validation'
import { stockUnitKeySchema } from '@/lib/stock'
import { maxAdjustedSubtotalMinor } from '@/lib/vat'
import { finalizeInvoiceWithSettlement } from '@/services/sale-settlement'
import { correctHistoricalSaleDate } from '@/services/historical-sale-date'
import { correctHistoricalSaleNumber } from '@/services/historical-sale-corrections'
import { getMarketContext } from '@/services/settings'

const optionalText = z.string().trim().max(500).optional()
const historicalSaleSchema = z.object({
  adjustedTotalMinor: z.number().int().min(0).max(maxAdjustedSubtotalMinor).optional(),
  customerPersonId: z.uuid().optional(),
  cashAccount: cashAccountSchema.optional(),
  deductHistoricalStock: z.boolean({ error: 'Choose whether to deduct stock.' }),
  employeeId: z.uuid().nullable().optional(),
  externalReference: z
    .string()
    .trim()
    .max(80)
    .transform((value) => value || undefined)
    .optional(),
  idempotencyKey: z.uuid(),
  saleDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid sale date.'),
  items: z
    .array(
      z.object({
        productId: z.uuid().optional(),
        stockUnitKey: stockUnitKeySchema.optional(),
        descriptionEnglish: optionalText,
        descriptionBangla: optionalText,
        descriptionArabic: optionalText,
        unitPriceMinor: z.number().int().min(0).max(100_000_000),
        lineSubtotalMinor: z.number().int().min(0).max(maxAdjustedSubtotalMinor).optional(),
        quantityMilliunits: z.number().int().min(1).max(100_000_000),
        vatCategory: z.enum(['standard', 'zero', 'exempt']).optional(),
        priceIncludesVat: z.boolean().optional(),
        translations: z
          .array(
            z.object({
              language: z.string().trim().min(2).max(16),
              name: z.string().trim().min(1).max(160),
            }),
          )
          .optional(),
      }),
    )
    .min(1, 'Add at least one item.'),
  settlement: saleSettlementSchema.optional(),
}).refine(({ settlement, cashAccount }) => !(settlement && cashAccount), 'Choose a payment method only for the amount received.')

export type HistoricalSaleInput = z.input<typeof historicalSaleSchema>

function revalidateHistoricalSales() {
  revalidatePath('/')
  revalidatePath('/historical-sales')
  revalidatePath('/invoices', 'layout')
  revalidatePath('/money', 'layout')
  revalidatePath('/reports', 'layout')
  revalidatePath('/service-board')
  revalidatePath('/stock', 'layout')
  revalidatePath('/checkout')
  revalidatePath('/products', 'layout')
  revalidatePath('/payroll')
}

const saleDateChangeSchema = z.object({
  invoiceId: z.uuid(),
  originalDate: z.iso.date(),
  saleDate: z.iso.date(),
  paymentIds: z.array(z.uuid()),
})

export async function correctHistoricalSaleDateAction(input: SaleDateChange): Promise<ActionResult> {
  await requirePosAccess('/invoices')
  const { dictionary: { saleDateCorrection: copy } } = await getDictionary()
  const parsed = saleDateChangeSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: copy.invalidDate }
  try {
    const error = await correctHistoricalSaleDate(parsed.data)
    if (error) return { ok: false, error: copy[error] }
  } catch {
    return { ok: false, error: copy.saveFailed }
  }
  revalidateHistoricalSales()
  return { ok: true }
}

const saleNumberChangeSchema = z.object({
  invoiceId: z.uuid(),
  originalNumber: z.string().min(1),
  invoiceNumber: z.string().trim().min(1).max(maxInvoiceNumberLength).regex(/^[^\r\n\t]+$/),
})

export async function correctHistoricalSaleNumberAction(input: SaleNumberChange): Promise<ActionResult> {
  await requirePosAccess('/invoices')
  const { dictionary: { saleNumberCorrection: copy } } = await getDictionary()
  const parsed = saleNumberChangeSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: copy.invalidNumber }
  try {
    const error = await correctHistoricalSaleNumber(parsed.data)
    if (error) return { ok: false, error: copy[error] }
  } catch {
    return { ok: false, error: copy.saveFailed }
  }
  revalidateHistoricalSales()
  return { ok: true }
}

export async function recordHistoricalSaleAction(
  input: HistoricalSaleInput,
): Promise<ActionResult<{ id: string }>> {
  await requirePosAccess()
  const parsed = historicalSaleSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }

  try {
    const market = await getMarketContext()
    if (!marketSupports(market.profile, 'historicalSales')) {
      throw new Error('Historical sales are not available for this market.')
    }
    if (parsed.data.saleDate > todayDateInput(market.profile)) {
      throw new Error('The original sale date cannot be in the future.')
    }
    const issuedAt = new Date(dateInputToISOString(parsed.data.saleDate, market.profile))
    const { invoice } = await finalizeInvoiceWithSettlement(
      {
        adjustedSubtotalMinor: parsed.data.adjustedTotalMinor,
        customerPersonId: parsed.data.customerPersonId,
        employeeId: parsed.data.employeeId,
        idempotencyKey: parsed.data.idempotencyKey,
        invoiceType: 'sales',
        items: parsed.data.items,
      },
      {
        entrySource: 'paperBackfill',
        cashAccount: parsed.data.cashAccount,
        requirePaymentAccount: true,
        deductHistoricalStock: parsed.data.deductHistoricalStock,
        externalReference: parsed.data.externalReference,
        issuedAt,
        issuedAtPrecision: 'dateOnly',
        salesChannel: 'checkout',
      },
      parsed.data.settlement,
    )

    revalidateHistoricalSales()
    return { ok: true, data: { id: invoice.id } }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to record the historical sale.',
    }
  }
}
