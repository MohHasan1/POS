import { toMarketDateInput } from '@/lib/calendar'
import { getDocumentMarket } from '@/lib/market'
import { invoiceCollectionAmount } from '@/lib/money-accounts'
import type { SaleSettlementInput } from '@/lib/money-types'
import type { FinalizeInvoiceInput } from '@/lib/pos-types'
import type { Invoice, MoneyAccount, MoneyPayment } from '@/payload-types'

import { finalizeInvoice, findByIdempotencyKey, type FinalizeInvoiceOptions } from './invoices'
import { createMoneyAccount, createMoneyPaymentInTransaction } from './money'
import { withStockTransaction } from './stock-ledger'

function relationshipId(value: { id: string } | null | string | undefined) {
  return typeof value === 'string' ? value : value?.id
}

export type FinalizedSale = {
  account?: MoneyAccount
  initialPayment?: MoneyPayment
  invoice: Invoice
}

export async function finalizeInvoiceWithSettlement(
  input: FinalizeInvoiceInput,
  options: FinalizeInvoiceOptions = {},
  settlement?: SaleSettlementInput,
): Promise<FinalizedSale> {
  if (!settlement) return { invoice: await finalizeInvoice(input, options) }

  return withStockTransaction(async (req) => {
    const { payload } = req
    const existing = await findByIdempotencyKey(input.idempotencyKey, req)
    if (existing) {
      const { docs: [account] } = await payload.find({
        collection: 'money-accounts', req, depth: 0, limit: 1,
        where: { invoice: { equals: existing.id } },
      })
      const initialPayment = account && settlement.initialPayment ? (await payload.find({
        collection: 'money-payments', req, depth: 0, limit: 1,
        where: {
          account: { equals: account.id },
          idempotencyKey: { equals: settlement.initialPayment.idempotencyKey },
        },
      })).docs[0] : undefined
      return { invoice: existing, account, initialPayment }
    }
    if (input.customerPersonId && input.customerPersonId !== settlement.personId) {
      throw new Error('Choose the same customer for the invoice and payment balance.')
    }
    const invoice = await finalizeInvoice({ ...input, customerPersonId: settlement.personId }, { ...options, unpaid: true }, req)
    const collectionAmount = invoiceCollectionAmount(invoice, settlement.excludeInvoiceVat)
    if (collectionAmount < 1) throw new Error('The amount to collect must be greater than zero.')
    if (
      settlement.initialPayment &&
      settlement.initialPayment.amountMinor >= collectionAmount
    ) {
      throw new Error('Amount paid must be less than the amount to collect.')
    }

    const profile = getDocumentMarket(invoice)
    const saleDate = toMarketDateInput(invoice.issuedAt, profile)
    const account = await createMoneyAccount(
      {
        direction: 'owedToUs',
        excludeInvoiceVat: settlement.excludeInvoiceVat,
        idempotencyKey: settlement.accountIdempotencyKey,
        invoiceId: invoice.id,
        kind: 'unpaidInvoice',
        personId: settlement.personId,
        recordDate: saleDate,
      },
      req,
    )
    if (
      relationshipId(account.invoice) !== invoice.id ||
      relationshipId(account.person) !== settlement.personId
    ) {
      throw new Error('The settlement key is already linked to another sale.')
    }

    const initialPayment = settlement.initialPayment
      ? await createMoneyPaymentInTransaction(
          {
            ...settlement.initialPayment,
            accountId: account.id,
            createReceiptVoucher: false,
            paymentDate: saleDate,
          },
          req,
        )
      : undefined
    if (initialPayment && relationshipId(initialPayment.account) !== account.id) {
      throw new Error('The payment key is already linked to another sale.')
    }

    return { account, initialPayment, invoice }
  })
}
