'use server'

import { requirePosAccess } from '@/lib/require-pos-access'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import type { ActionResult } from '@/actions/products'
import type { MoneyAccountInput, MoneyAccountUpdateInput, MoneyAdditionInput, MoneyEntryEdit, MoneyPaymentInput, SplitPaymentInput } from '@/lib/money-types'
import { cashAccountSchema } from '@/lib/cash'
import { moneyRecordDetailsSchema, type MoneyRecordDetails } from '@/lib/money-record-details'
import { addMoneyAmount, voidMoneyAddition } from '@/services/money-additions'
import { updateMoneyEntry } from '@/services/money-entry-edits'
import { createSplitPayment } from '@/services/money-split-payments'
import {
  createMoneyAccount,
  createMoneyPayment,
  createMoneyPerson,
  restoreInvoiceMoneyAccount,
  updateMoneyAccount,
  updateMoneyPerson,
  updateMoneyRecordDetails,
  voidMoneyAccount,
  voidMoneyPayment,
} from '@/services/money'

const optionalText = (max: number) => z.string().trim().max(max).optional()
const amountSchema = z.number().int().positive().max(99_999_999_999)
const voidSchema = z.object({ id: z.uuid(), reason: z.string().trim().min(1).max(500) })
const productSchema = z.object({
  productId: z.uuid(),
  quantityMilliunits: z.number().int().positive().max(100_000_000),
  unitPriceMinor: z.number().int().nonnegative().max(99_999_999_999).optional(),
})
const accountSchema = z.object({
  ...moneyRecordDetailsSchema.partial().shape,
  openingCashAccount: cashAccountSchema.optional(),
  direction: z.enum(['owedToUs', 'weOwe']),
  dueDate: z.iso.date().optional(),
  excludeInvoiceVat: z.boolean().optional(),
  idempotencyKey: z.uuid(),
  invoiceId: z.uuid().optional(),
  kind: z.enum(['unpaidInvoice', 'moneyLent', 'supplierCredit', 'pastTransaction', 'borrowedMoney', 'other']),
  originalAmountMinor: amountSchema.optional(),
  personId: z.uuid(),
  products: z.array(productSchema).max(100).optional(),
  recordDate: z.iso.date(),
})
const personSchema = z.object({
  address: optionalText(300),
  email: z.string().trim().max(254).pipe(z.email().or(z.literal(''))).optional(),
  name: z.string().trim().min(1).max(160),
  note: optionalText(500),
  phone: optionalText(40),
})
const paymentDetailsSchema = z
  .object({
    amountMinor: amountSchema,
    bankName: optionalText(200),
    chequeDate: z.iso.date().optional(),
    chequeNumber: optionalText(200),
    affectsProfit: z.boolean().optional(),
    expectedEligibleMinor: z.int().nonnegative().optional(),
    registerMinor: z.int().nonnegative().optional(),
    countInMoneyOut: z.boolean().optional(),
    createReceiptVoucher: z.boolean().optional(),
    idempotencyKey: z.uuid(),
    note: optionalText(500),
    otherDescription: optionalText(500),
    otherReference: optionalText(200),
    paymentDate: z.iso.date(),
    paymentMethod: z.enum(['cash', 'bank_transfer', 'cheque', 'other']),
    reference: optionalText(120),
    transactionReference: optionalText(200),
    transferDate: z.iso.date().optional(),
  })
  .superRefine((value, context) => {
    if (
      value.paymentMethod === 'bank_transfer' &&
      (!value.bankName || !value.transactionReference || !value.transferDate)
    ) {
      context.addIssue({ code: 'custom', message: 'Bank name, transfer date and reference are required.' })
    }
    if (
      value.paymentMethod === 'cheque' &&
      (!value.bankName || !value.chequeDate || !value.chequeNumber)
    ) {
      context.addIssue({ code: 'custom', message: 'Bank name, cheque date and cheque number are required.' })
    }
    if (value.paymentMethod === 'other' && !value.otherDescription) {
      context.addIssue({ code: 'custom', message: 'Describe the payment method.' })
    }
  })

const paymentSchema = paymentDetailsSchema.safeExtend({ accountId: z.uuid() })
const splitSchema = paymentDetailsSchema.safeExtend({
  personId: z.uuid(),
  direction: z.enum(['owedToUs', 'weOwe']),
  allocations: z.array(z.object({ accountId: z.uuid(), amountMinor: amountSchema })).min(2),
})
const additionSchema = z.object({
  accountId: z.uuid(),
  amountMinor: amountSchema,
  cashAccount: cashAccountSchema.optional(),
  description: z.string().trim().min(1).max(500),
  entryDate: z.iso.date(),
  idempotencyKey: z.uuid(),
})

function resultError(error: unknown): ActionResult {
  return { ok: false, error: error instanceof Error ? error.message : 'Unable to update money records.' }
}

function revalidateMoney(invoiceId?: string) {
  revalidatePath('/people')
  revalidatePath('/money/owed-to-us')
  revalidatePath('/money/we-owe')
  revalidatePath('/money/goals')
  revalidatePath('/money/records/[recordId]', 'page')
  revalidatePath('/money/records/[recordId]/print', 'page')
  revalidatePath('/money/people/[personId]', 'page')
  revalidatePath('/receipt-vouchers', 'layout')
  revalidatePath('/stock', 'layout')
  revalidatePath('/expenses')
  revalidatePath('/expenses/stock-purchases')
  revalidatePath('/service-board')
  revalidatePath('/reports')
  revalidatePath('/reports/cash')
  revalidatePath('/reports/print')
  revalidatePath('/')
  revalidatePath('/invoices')
  if (invoiceId) revalidatePath(`/invoices/${invoiceId}`)
  else revalidatePath('/invoices/[id]', 'page')
}

export async function createMoneyPersonAction(input: {
  address?: string
  email?: string
  name: string
  note?: string
  phone?: string
}): Promise<ActionResult<{ id: string; name: string }>> {
  await requirePosAccess()
  const parsed = personSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }
  try {
    const person = await createMoneyPerson(parsed.data)
    revalidateMoney()
    return { ok: true, data: { id: person.id, name: person.name } }
  } catch (error) {
    return resultError(error)
  }
}

export async function updateMoneyPersonAction(
  id: string,
  input: {
    active: boolean
    address?: string
    email?: string
    name: string
    note?: string
    phone?: string
  },
): Promise<ActionResult> {
  await requirePosAccess()
  const parsed = personSchema.extend({ active: z.boolean(), id: z.uuid() }).safeParse({ id, ...input })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }
  try {
    await updateMoneyPerson(parsed.data.id, parsed.data)
    revalidateMoney()
    return { ok: true }
  } catch (error) {
    return resultError(error)
  }
}

export async function createMoneyAccountAction(
  input: MoneyAccountInput & { restoreRevision?: string },
): Promise<ActionResult<{ id: string }>> {
  await requirePosAccess()
  const parsed = accountSchema.extend({ restoreRevision: z.iso.datetime().optional() }).safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }
  try {
    const { restoreRevision, ...data } = parsed.data
    const account = restoreRevision
      ? await restoreInvoiceMoneyAccount(data, restoreRevision)
      : await createMoneyAccount(data)
    revalidateMoney(typeof account.invoice === 'string' ? account.invoice : account.invoice?.id)
    return { ok: true, data: { id: account.id } }
  } catch (error) {
    return resultError(error)
  }
}

export async function updateMoneyAccountAction(
  id: string,
  input: MoneyAccountUpdateInput,
): Promise<ActionResult> {
  await requirePosAccess()
  const parsed = accountSchema
    .omit({ direction: true, idempotencyKey: true, invoiceId: true, openingCashAccount: true })
    .extend({ id: z.uuid() })
    .safeParse({ id, ...input })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }
  try {
    const { id: parsedId, ...data } = parsed.data
    const account = await updateMoneyAccount(parsedId, data)
    revalidateMoney(typeof account.invoice === 'string' ? account.invoice : account.invoice?.id)
    return { ok: true }
  } catch (error) {
    return resultError(error)
  }
}

export async function updateMoneyRecordDetailsAction(id: string, details: MoneyRecordDetails): Promise<ActionResult> {
  await requirePosAccess()
  try {
    await updateMoneyRecordDetails(id, details)
    revalidatePath('/money/owed-to-us')
    revalidatePath('/money/we-owe')
    revalidatePath('/money/people/[personId]', 'page')
    revalidatePath('/money/records/' + id, 'layout')
    return { ok: true }
  } catch (error) {
    return resultError(error)
  }
}

export async function voidMoneyAccountAction(id: string, reason: string): Promise<ActionResult> {
  await requirePosAccess()
  const parsed = voidSchema.safeParse({ id, reason })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }
  try {
    const account = await voidMoneyAccount(parsed.data.id, parsed.data.reason)
    revalidateMoney(typeof account.invoice === 'string' ? account.invoice : account.invoice?.id)
    return { ok: true }
  } catch (error) {
    return resultError(error)
  }
}

export async function addMoneyAmountAction(input: MoneyAdditionInput): Promise<ActionResult> {
  await requirePosAccess()
  const parsed = additionSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }
  try {
    await addMoneyAmount(parsed.data)
    revalidateMoney()
    return { ok: true }
  } catch (error) {
    return resultError(error)
  }
}

export async function voidMoneyAdditionAction(id: string, reason: string): Promise<ActionResult> {
  await requirePosAccess()
  const parsed = voidSchema.safeParse({ id, reason })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }
  try {
    await voidMoneyAddition(parsed.data.id, parsed.data.reason)
    revalidateMoney()
    return { ok: true }
  } catch (error) {
    return resultError(error)
  }
}

export async function createSplitPaymentAction(input: SplitPaymentInput): Promise<ActionResult> {
  await requirePosAccess()
  const parsed = splitSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }
  try {
    if (parsed.data.direction === 'weOwe' && parsed.data.affectsProfit == null) {
      throw new Error('Choose whether the payment affects profit.')
    }
    await createSplitPayment(parsed.data)
    revalidateMoney()
    return { ok: true }
  } catch (error) {
    return resultError(error)
  }
}

export async function createMoneyPaymentAction(
  input: MoneyPaymentInput,
): Promise<ActionResult<{ id: string }>> {
  await requirePosAccess()
  const parsed = paymentSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }
  try {
    const payment = await createMoneyPayment(parsed.data, true)
    revalidateMoney()
    return { ok: true, data: { id: payment.id } }
  } catch (error) {
    return resultError(error)
  }
}

export async function voidMoneyPaymentAction(id: string, reason: string): Promise<ActionResult> {
  await requirePosAccess()
  const parsed = voidSchema.safeParse({ id, reason })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message }
  try {
    await voidMoneyPayment(parsed.data.id, parsed.data.reason)
    revalidateMoney()
    return { ok: true }
  } catch (error) {
    return resultError(error)
  }
}

export async function updateMoneyEntryAction(input: MoneyEntryEdit): Promise<ActionResult> {
  await requirePosAccess()
  try {
    await updateMoneyEntry(input)
    revalidateMoney()
    return { ok: true }
  } catch (error) {
    return resultError(error)
  }
}
