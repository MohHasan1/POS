'use server'

import { invoiceCreditSchema, type InvoiceCreditInput } from '@/lib/invoice-credit'
import { moneyRelationId } from '@/lib/money-accounts'
import { issueInvoiceCredit } from '@/services/invoice-credits'
import { requirePosAccess } from '@/lib/require-pos-access'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { cashAccountSchema, type CashAccount } from '@/lib/cash'

import type { ActionResult } from './products'
import type { FinalizeInvoiceInput } from '@/lib/pos-types'
import type { SaleSettlementInput } from '@/lib/money-types'
import { saleSettlementSchema } from '@/lib/sale-settlement-validation'
import { checkoutPurchaseSchema, stockUnitKeySchema, type CheckoutPurchaseInput } from '@/lib/stock'
import { maxAdjustedSubtotalMinor } from '@/lib/vat'
import { finalizeCheckoutSale } from '@/services/checkout-sale'

const optionalText = z.string().trim().max(500).optional()
const checkoutSchema = z.object({
  adjustedSubtotalMinor: z.number().int().min(0).max(maxAdjustedSubtotalMinor).optional(),
  bankPending: z.boolean().optional(),
  cashAccount: cashAccountSchema.optional(),
  customerPersonId: z.uuid().optional(),
  employeeId: z.uuid().nullable().optional(),
  idempotencyKey: z.uuid(),
  invoiceType: z.enum(['sales', 'simplified', 'standard']),
  buyer: z
    .object({
      name: optionalText,
      address: optionalText,
      vatNumber: optionalText,
      identification: optionalText,
    })
    .optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid().optional(),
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
  purchase: checkoutPurchaseSchema.optional(),
  correction: invoiceCreditSchema.extend({ kind: z.literal('replace') }).optional(),
}).refine(({ cashAccount, settlement }) => cashAccount || settlement, 'Select Cash or Bank to record this sale.')

export type CheckoutSaleInput = FinalizeInvoiceInput & {
  bankPending?: boolean
  cashAccount?: CashAccount
  settlement?: SaleSettlementInput
  purchase?: CheckoutPurchaseInput
  correction?: InvoiceCreditInput
}

export async function finalizeInvoiceAction(
  input: CheckoutSaleInput,
): Promise<ActionResult<{ id: string }>> {
  await requirePosAccess()
  const parsed = checkoutSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }

  try {
    const { bankPending, cashAccount, settlement, purchase, correction, ...invoiceInput } = parsed.data
    if (correction) {
      if (purchase) throw new Error('Post purchases separately when replacing an invoice.')
      const note = await issueInvoiceCredit(correction, { invoice: invoiceInput, cashAccount, bankPending, settlement })
      for (const path of ['/', '/invoices', '/credit-notes', `/invoices/${correction.invoiceId}`, '/money/owed-to-us', '/money/we-owe', '/payroll', '/reports', '/reports/cash', '/service-board', '/stock', '/products', '/products/stats']) revalidatePath(path)
      revalidatePath('/products/[id]', 'page')
      return { ok: true, data: { id: moneyRelationId(note.replacement)! } }
    }
    const { invoice } = await finalizeCheckoutSale(
      invoiceInput as FinalizeInvoiceInput,
      { bankPending, cashAccount },
      settlement,
      purchase,
    )
    revalidatePath('/')
    revalidatePath('/invoices')
    revalidatePath('/money/owed-to-us')
    if (purchase) {
      revalidatePath('/checkout')
      revalidatePath('/stock/purchases')
      revalidatePath('/money/we-owe')
      revalidatePath('/expenses')
      revalidatePath('/expenses/stock-purchases')
      revalidatePath('/money/records/[recordId]', 'page')
      revalidatePath('/money/goals')
      revalidatePath('/products')
    }
    revalidatePath('/reports')
    revalidatePath('/reports/cash')
    revalidatePath('/service-board')
    revalidatePath('/stock', 'layout')
    revalidatePath('/products/stats')
    revalidatePath('/products/[id]', 'page')
    return { ok: true, data: { id: invoice.id } }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to finalize the invoice.',
    }
  }
}
