'use server'

import { revalidatePath } from 'next/cache'

import { invoiceCreditSchema, type InvoiceCreditInput, type InvoiceRefundInput } from '@/lib/invoice-credit'
import { requirePosAccess } from '@/lib/require-pos-access'
import { issueInvoiceCredit, recordInvoiceRefund } from '@/services/invoice-credits'

export async function issueInvoiceCreditAction(input: InvoiceCreditInput) {
  await requirePosAccess()
  try {
    const parsed = invoiceCreditSchema.parse(input)
    const note = await issueInvoiceCredit(parsed)
    for (const path of ['/', '/invoices', '/credit-notes', '/money/owed-to-us', '/money/we-owe', '/payroll', '/reports', '/reports/cash', '/service-board', '/stock', '/products', '/products/stats']) {
      revalidatePath(path)
    }
    revalidatePath(`/invoices/${parsed.invoiceId}`)
    revalidatePath('/products/[id]', 'page')
    return { ok: true as const, id: note.id }
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : 'Unable to issue the credit note.' }
  }
}

export async function recordInvoiceRefundAction(input: InvoiceRefundInput) {
  await requirePosAccess()
  try {
    await recordInvoiceRefund(input)
    for (const path of ['/', '/money/we-owe', '/reports', '/reports/cash', `/credit-notes/${input.noteId}`]) revalidatePath(path)
    return { ok: true as const }
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : 'Unable to record the refund.' }
  }
}
