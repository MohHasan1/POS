import type { CollectionConfig } from 'payload'

const deny = () => false

export const ProductCategories: CollectionConfig = {
  slug: 'product-categories',
  admin: { hidden: true },
  access: { create: deny, read: deny, update: deny, delete: deny },
  fields: [
    { name: 'id', type: 'text', required: true },
    { name: 'name', type: 'text', required: true, maxLength: 80 },
    { name: 'identity', type: 'text', required: true, unique: true },
    { name: 'archived', type: 'checkbox', required: true, defaultValue: false },
  ],
}
