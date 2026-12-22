import type { CollectionConfig } from 'payload'
import { CATEGORY_CODE_MAX_LENGTH, CATEGORY_DESCRIPTION_MAX_LENGTH } from '@/lib/product-categories'

const deny = () => false

export const ProductCategories: CollectionConfig = {
  slug: 'product-categories',
  admin: { hidden: true },
  access: { create: deny, read: deny, update: deny, delete: deny },
  fields: [
    { name: 'id', type: 'text', required: true },
    { name: 'name', type: 'text', required: true, maxLength: 80 },
    { name: 'identity', type: 'text', required: true, unique: true },
    { name: 'code', type: 'text', maxLength: CATEGORY_CODE_MAX_LENGTH, unique: true },
    { name: 'description', type: 'textarea', maxLength: CATEGORY_DESCRIPTION_MAX_LENGTH },
    { name: 'archived', type: 'checkbox', required: true, defaultValue: false },
  ],
}
