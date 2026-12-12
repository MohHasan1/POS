import { randomUUID } from 'node:crypto'
import type { CollectionConfig, Field } from 'payload'

const deny = () => false
const access = { create: deny, read: deny, update: deny, delete: deny }
const id: Field = { name: 'id', type: 'text', required: true, defaultValue: randomUUID }
const amount = (name: string): Field => ({ name, type: 'number', required: true })

export const InvoiceCreditNotes: CollectionConfig = {
  slug: 'invoice-credit-notes',
  admin: { hidden: true },
  access,
  fields: [
    id,
    { name: 'number', type: 'text', required: true, unique: true },
    { name: 'requestId', type: 'text', required: true, unique: true },
    { name: 'invoice', type: 'relationship', relationTo: 'invoices', required: true, index: true },
    { name: 'replacement', type: 'relationship', relationTo: 'invoices', unique: true },
    { name: 'issuedAt', type: 'date', required: true, index: true },
    { name: 'kind', type: 'select', options: ['return', 'discount', 'reverse', 'replace'], required: true },
    { name: 'reason', type: 'text', required: true, maxLength: 500 },
    amount('netMinor'),
    amount('vatMinor'),
    amount('totalMinor'),
    amount('collectionMinor'),
    amount('refundDueMinor'),
    amount('refundVatMinor'),
    amount('carriedMinor'),
    amount('carriedVatMinor'),
    { name: 'funding', type: 'json' },
    { name: 'qrPayload', type: 'textarea' },
    {
      name: 'items', type: 'array', required: true,
      fields: [
        { name: 'invoiceItemId', type: 'text', required: true },
        { name: 'product', type: 'relationship', relationTo: 'products', index: true },
        amount('quantityMilliunits'), amount('restockedPieces'),
        amount('netMinor'), amount('vatMinor'), amount('totalMinor'),
        { name: 'directCostMinor', type: 'number' },
        amount('stockCostMinor'), amount('commissionMinor'),
      ],
    },
  ],
}

export const InvoiceRefunds: CollectionConfig = {
  slug: 'invoice-refunds',
  admin: { hidden: true },
  access,
  fields: [
    id,
    { name: 'requestId', type: 'text', required: true, unique: true },
    { name: 'note', type: 'relationship', relationTo: 'invoice-credit-notes', required: true, index: true },
    { name: 'paidAt', type: 'date', required: true, index: true },
    { name: 'account', type: 'select', options: ['cash', 'bank'], required: true },
    amount('amountMinor'),
    amount('vatMinor'),
  ],
}
