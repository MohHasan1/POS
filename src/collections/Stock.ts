import type { CollectionConfig, Field } from 'payload'

const deny = () => false
const access = { create: deny, delete: deny, read: deny, update: deny }
const id: Field = { name: 'id', type: 'text', required: true }

export const StockPurchases: CollectionConfig = {
  slug: 'stock-purchases',
  admin: { hidden: true },
  access,
  fields: [
    id,
    { name: 'number', type: 'text', required: true, unique: true },
    { name: 'postedAt', type: 'date', required: true, index: true },
    { name: 'supplier', type: 'relationship', relationTo: 'money-people', index: true },
    { name: 'supplierName', type: 'text' },
    { name: 'supplierDate', type: 'date' },
    { name: 'reference', type: 'text' },
    { name: 'note', type: 'textarea' },
    { name: 'countryCode', type: 'text', required: true },
    { name: 'currencyCode', type: 'text', required: true },
    { name: 'currencyMinorUnitDigits', type: 'number', required: true },
    { name: 'timeZone', type: 'text', required: true },
    { name: 'totalMinor', type: 'number', required: true },
    { name: 'excludedVatMinor', type: 'number', required: true },
    { name: 'registerMinor', type: 'number', min: 0 },
    { name: 'excludeFromCash', type: 'checkbox' },
    { name: 'directPaymentAccount', type: 'select', options: ['cash', 'bank'] },
    { name: 'checkoutInvoice', type: 'relationship', relationTo: 'invoices', unique: true },
    {
      name: 'items',
      type: 'array',
      required: true,
      minRows: 1,
      fields: [
        { name: 'product', type: 'relationship', relationTo: 'products', required: true, index: true },
        { name: 'productName', type: 'text', required: true },
        { name: 'sku', type: 'text' },
        { name: 'unitKey', type: 'text', required: true },
        { name: 'unitName', type: 'text', required: true },
        { name: 'piecesPerUnit', type: 'number', required: true },
        { name: 'quantity', type: 'number', required: true },
        { name: 'unitPriceMinor', type: 'number', required: true },
        { name: 'lineTotalMinor', type: 'number', min: 0 },
        { name: 'excludedVatMinor', type: 'number', required: true },
        { name: 'chargeMinor', type: 'number', min: 0 },
      ],
    },
  ],
}

export const StockMovements: CollectionConfig = {
  slug: 'stock-movements',
  admin: { hidden: true },
  access,
  indexes: [{ fields: ['product', 'sequence'], unique: true }],
  fields: [
    id,
    { name: 'product', type: 'relationship', relationTo: 'products', required: true, index: true },
    { name: 'sequence', type: 'number', required: true },
    { name: 'kind', type: 'select', options: ['purchase', 'sale', 'count', 'return'], required: true },
    { name: 'postedAt', type: 'date', required: true, index: true },
    { name: 'quantityPieces', type: 'number', required: true },
    { name: 'balancePieces', type: 'number', required: true },
    { name: 'costMinor', type: 'number', required: true },
    { name: 'remainingPieces', type: 'number', required: true, index: true },
    { name: 'remainingCostMinor', type: 'number', required: true },
    { name: 'estimatedPieces', type: 'number' },
    { name: 'countCostUnitKey', type: 'text' },
    { name: 'countCostSource', type: 'select', options: ['manual', 'custom', 'sameUnit', 'allPurchases', 'configured', 'fallback', 'unpriced'] },
    { name: 'historyDeletedAt', type: 'date' },
    { name: 'note', type: 'textarea' },
    { name: 'person', type: 'relationship', relationTo: 'money-people', index: true },
    { name: 'personName', type: 'text' },
    { name: 'purchase', type: 'relationship', relationTo: 'stock-purchases', index: true },
    { name: 'purchaseItemId', type: 'text' },
    { name: 'purchaseUnitKey', type: 'text' },
    { name: 'purchasePiecesPerUnit', type: 'number', min: 1 },
    { name: 'invoice', type: 'relationship', relationTo: 'invoices', index: true },
    { name: 'creditNote', type: 'relationship', relationTo: 'invoice-credit-notes', index: true },
    {
      name: 'allocations',
      type: 'array',
      fields: [
        { name: 'lotId', type: 'text', required: true },
        { name: 'pieces', type: 'number', required: true },
        { name: 'costMinor', type: 'number', required: true },
      ],
    },
  ],
}

export const StockPurchaseRevisions: CollectionConfig = {
  slug: 'stock-purchase-revisions',
  admin: { hidden: true },
  access,
  fields: [
    id,
    { name: 'purchase', type: 'relationship', relationTo: 'stock-purchases', required: true, index: true },
    { name: 'before', type: 'json', required: true },
    { name: 'after', type: 'json', required: true },
  ],
}

export const StockCostCorrections: CollectionConfig = {
  slug: 'stock-cost-corrections',
  admin: { hidden: true },
  access,
  fields: [
    id,
    { name: 'product', type: 'relationship', relationTo: 'products', required: true, index: true },
    { name: 'lotId', type: 'text', required: true, index: true },
    { name: 'postedAt', type: 'date', required: true },
    { name: 'remainingPieces', type: 'number', required: true },
    { name: 'previousCostMinor', type: 'number', required: true },
    { name: 'newCostMinor', type: 'number', required: true },
    { name: 'source', type: 'select', options: ['manual', 'custom', 'sameUnit', 'allPurchases', 'configured', 'fallback'], required: true },
    { name: 'unitName', type: 'text', required: true },
    { name: 'piecesPerUnit', type: 'number', required: true },
    { name: 'unitCostMinor', type: 'number', required: true },
    { name: 'unitCostSubminor', type: 'number', min: 0 },
    { name: 'note', type: 'text' },
  ],
}

// Retain only request IDs to prevent a purged count from being posted twice.
export const StockCountPurges: CollectionConfig = {
  slug: 'stock-count-purges',
  admin: { hidden: true },
  access,
  fields: [id],
}
