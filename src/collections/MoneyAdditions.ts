import { randomUUID } from 'node:crypto'
import type { CollectionConfig } from 'payload'
import { refreshPaymentProfit } from '@/services/payment-profit'

const deny = () => false

export const MoneyAdditions: CollectionConfig = {
  slug: 'money-additions',
  hooks: { afterChange: [refreshPaymentProfit] },
  admin: { hidden: true },
  access: { create: deny, read: deny, update: deny, delete: deny },
  fields: [
    { name: 'id', type: 'text', required: true, defaultValue: randomUUID },
    { name: 'idempotencyKey', type: 'text', required: true, unique: true, index: true },
    { name: 'account', type: 'relationship', relationTo: 'money-accounts', required: true, index: true },
    { name: 'stockPurchase', type: 'relationship', relationTo: 'stock-purchases', unique: true },
    { name: 'entryDate', type: 'date', required: true, index: true },
    { name: 'description', type: 'text', required: true, maxLength: 500 },
    { name: 'amountMinor', type: 'number', required: true, min: 1 },
    { name: 'cashAccount', type: 'select', options: ['cash', 'bank'] },
    { name: 'status', type: 'select', required: true, defaultValue: 'confirmed', options: ['confirmed', 'voided'] },
    { name: 'voidedAt', type: 'date' },
    { name: 'voidReason', type: 'textarea', maxLength: 500 },
  ],
}
