import type { CollectionConfig } from 'payload'

const deny = () => false

export const StockUnitDefinitions: CollectionConfig = {
  slug: 'stock-unit-definitions',
  admin: { hidden: true },
  access: { create: deny, read: deny, update: deny, delete: deny },
  fields: [
    { name: 'id', type: 'text', required: true },
    { name: 'name', type: 'text', required: true, maxLength: 60 },
    { name: 'pieces', type: 'number', required: true, min: 1, max: 100_000 },
    { name: 'identity', type: 'text', required: true, unique: true },
    { name: 'archived', type: 'checkbox', required: true, defaultValue: false },
  ],
}
