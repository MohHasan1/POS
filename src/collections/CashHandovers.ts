import type { CollectionConfig } from 'payload'

const deny = () => false

export const CashHandovers: CollectionConfig = {
  slug: 'cash-handovers',
  admin: { hidden: true },
  lockDocuments: false,
  access: { create: deny, read: deny, update: deny, delete: deny },
  fields: [
    { name: 'id', type: 'text', required: true },
    { name: 'businessDate', type: 'text', required: true },
    { name: 'startedAt', type: 'date', required: true },
    { name: 'countryCode', type: 'text', required: true },
  ],
}
