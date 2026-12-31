import type { CollectionConfig } from 'payload'
import { randomUUID } from 'node:crypto'

import { allocateProductSku } from '@/lib/product-sku'
import { PRODUCT_INTERNAL_INFO_MAX_LENGTH } from '@/lib/pos-types'

const authenticated = ({ req }: { req: { user: unknown } }) => Boolean(req.user)
const stockManaged = { admin: { hidden: true }, access: { create: () => false, update: () => false } }
const sellingLimits = [
  { name: 'minSellingPriceMinor', type: 'number', min: 0 },
  { name: 'maxSellingPriceMinor', type: 'number', min: 0 },
] as const

export const Products: CollectionConfig = {
  slug: 'products',
  defaultPopulate: { internalInfo: false },
  admin: {
    defaultColumns: ['nameEnglish', 'sku', 'priceMinor', 'vatCategory', 'active'],
    useAsTitle: 'nameEnglish',
  },
  access: {
    create: authenticated,
    delete: ({ req }) => authenticated({ req }) ? { stockRevision: { exists: false } } : false,
    read: authenticated,
    update: authenticated,
  },
  hooks: {
    beforeValidate: [async ({ data, originalDoc, req }) => {
      if (!data || data.sku?.trim()) return data
      const existingSku = originalDoc?.sku
      if (existingSku?.trim()) return { ...data, sku: existingSku }

      const sku = await allocateProductSku(async (candidate) => {
        const { totalDocs } = await req.payload.count({
          collection: 'products', req, where: { sku: { equals: candidate } },
        })
        return totalDocs > 0
      })
      return { ...data, sku }
    }],
  },
  fields: [
    { name: 'id', type: 'text', required: true, defaultValue: () => randomUUID() },
    { name: 'nameEnglish', type: 'text', required: true },
    { name: 'nameBangla', type: 'text' },
    { name: 'nameArabic', type: 'text' },
    {
      name: 'translations',
      type: 'array',
      fields: [
        { name: 'language', type: 'text', required: true, maxLength: 16 },
        { name: 'name', type: 'text', required: true, maxLength: 160 },
      ],
    },
    { name: 'sku', type: 'text', unique: true },
    { name: 'category', type: 'relationship', relationTo: 'product-categories', index: true },
    {
      name: 'internalInfo',
      type: 'text',
      maxLength: PRODUCT_INTERNAL_INFO_MAX_LENGTH,
      hooks: {
        beforeValidate: [({ value }) => typeof value === 'string' ? value.trim() || null : value],
      },
      validate: (value: unknown) => {
        if (value == null || value === '') return true
        return typeof value === 'string' && value.length <= PRODUCT_INTERNAL_INFO_MAX_LENGTH && !/[\r\n]/.test(value)
          || `Enter a single line of up to ${PRODUCT_INTERNAL_INFO_MAX_LENGTH} characters.`
      },
    },
    { name: 'trackStock', type: 'checkbox', defaultValue: false, index: true, ...stockManaged },
    { name: 'stockOnHand', type: 'number', index: true, ...stockManaged },
    { name: 'stockRevision', type: 'number', ...stockManaged },
    { name: 'lastStockUnitCostMinor', type: 'number', min: 0, ...stockManaged },
    { name: 'lowStockThreshold', type: 'number', min: 0, ...stockManaged },
    {
      name: 'stockUnits',
      type: 'array',
      ...stockManaged,
      fields: [
        { name: 'key', type: 'text', required: true },
        { name: 'name', type: 'text', required: true, maxLength: 60 },
        { name: 'pieces', type: 'number', required: true, min: 1 },
        { name: 'definition', type: 'relationship', relationTo: 'stock-unit-definitions', index: true },
        { name: 'buy', type: 'checkbox', required: true },
        { name: 'sell', type: 'checkbox', required: true },
        { name: 'priceMinor', type: 'number', min: 0 },
        ...sellingLimits,
        { name: 'fallbackCostMinor', type: 'number', min: 0 },
        { name: 'fallbackCostSubminor', type: 'number', min: 0 },
        { name: 'useFallbackCost', type: 'checkbox' },
        // Preserve both original rates for the one-time conversion.
        { name: 'previousFallbackCostMinor', type: 'number', ...stockManaged },
        { name: 'previousFallbackCostSubminor', type: 'number', ...stockManaged },
        { name: 'customBuyingPriceMinor', type: 'number', ...stockManaged },
        { name: 'customBuyingPriceSubminor', type: 'number', ...stockManaged },
        { name: 'useCustomBuyingPrice', type: 'checkbox', ...stockManaged },
        { name: 'externalCode', type: 'text', unique: true },
      ],
    },
    {
      name: 'priceMinor',
      type: 'number',
      required: true,
      min: 0,
      admin: { description: 'Selling price in the configured currency minor unit.' },
    },
    ...sellingLimits,
    {
      name: 'unitCostMinor',
      type: 'number',
      min: 0,
      admin: { description: 'Optional VAT-exclusive direct cost per sold unit.' },
    },
    {
      name: 'vatCategory',
      type: 'select',
      defaultValue: 'standard',
      required: true,
      options: [
        { label: 'Standard rated (15%)', value: 'standard' },
        { label: 'Zero rated', value: 'zero' },
        { label: 'Exempt', value: 'exempt' },
      ],
    },
    { name: 'priceIncludesVat', type: 'checkbox', defaultValue: true, required: true },
    { name: 'active', type: 'checkbox', defaultValue: true, required: true },
  ],
}
