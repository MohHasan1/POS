import type { CollectionConfig } from 'payload'
import { invoiceHistoryOrder } from '@/lib/invoice-number'
import { postCashInvoice } from '@/services/cash-postings'
import { randomUUID } from 'node:crypto'

const authenticated = ({ req }: { req: { user: unknown } }) => Boolean(req.user)

export const Invoices: CollectionConfig = {
  slug: 'invoices',
  hooks: {
    beforeChange: [({ data, originalDoc }) => {
      const invoice = { ...originalDoc, ...data }
      if (invoice.issuedAt && invoice.invoiceNumber) data.historyOrder = invoiceHistoryOrder(invoice)
      return data
    }],
    afterChange: [postCashInvoice],
  },
  admin: {
    defaultColumns: ['invoiceNumber', 'entrySource', 'invoiceType', 'issuedAt', 'totalMinor'],
    useAsTitle: 'invoiceNumber',
  },
  access: {
    create: authenticated,
    delete: () => false,
    read: authenticated,
    update: () => false,
  },
  fields: [
    { name: 'id', type: 'text', required: true, defaultValue: () => randomUUID() },
    { name: 'historyOrder', type: 'text', index: true, admin: { hidden: true } },
    { name: 'invoiceNumber', type: 'text', required: true, unique: true, index: true },
    {
      name: 'previousNumbers',
      type: 'array',
      admin: { readOnly: true },
      fields: [{ name: 'number', type: 'text', required: true, unique: true, index: true }],
    },
    { name: 'idempotencyKey', type: 'text', required: true, unique: true, index: true },
    {
      name: 'invoiceType',
      type: 'select',
      required: true,
      options: [
        { label: 'Sales Invoice', value: 'sales' },
        { label: 'Simplified Tax Invoice', value: 'simplified' },
        { label: 'Standard Tax Invoice', value: 'standard' },
      ],
    },
    { name: 'countryCode', type: 'text', defaultValue: 'SA' },
    { name: 'currencyCode', type: 'text', defaultValue: 'SAR' },
    { name: 'currencyMinorUnitDigits', type: 'number', defaultValue: 2 },
    { name: 'timeZone', type: 'text', defaultValue: 'Asia/Riyadh' },
    { name: 'taxMode', type: 'text', defaultValue: 'saudiVat' },
    { name: 'documentLanguage', type: 'text', defaultValue: 'ar' },
    { name: 'secondaryLanguage', type: 'text', defaultValue: 'ar' },
    {
      name: 'salesChannel',
      type: 'select',
      defaultValue: 'checkout',
      required: true,
      options: [
        { label: 'Checkout', value: 'checkout' },
        { label: 'Service Board', value: 'serviceBoard' },
      ],
    },
    {
      name: 'entrySource',
      type: 'select',
      defaultValue: 'live',
      required: true,
      options: [
        { label: 'Live POS sale', value: 'live' },
        { label: 'Paper backfill', value: 'paperBackfill' },
      ],
    },
    {
      name: 'externalReference',
      type: 'text',
      unique: true,
      index: true,
      maxLength: 80,
    },
    {
      name: 'issuedAtPrecision',
      type: 'select',
      defaultValue: 'exact',
      required: true,
      options: [
        { label: 'Exact date and time', value: 'exact' },
        { label: 'Date only', value: 'dateOnly' },
      ],
    },
    { name: 'issuedAt', type: 'date', required: true, index: true },
    { name: 'cashAccount', type: 'select', options: ['cash', 'bank'] },
    { name: 'bankPending', type: 'checkbox' },
    { name: 'employee', type: 'relationship', relationTo: 'employees', index: true },
    { name: 'customerPerson', type: 'relationship', relationTo: 'money-people', index: true },
    { name: 'customerSnapshotName', type: 'text', maxLength: 160 },
    {
      name: 'employeeSnapshot',
      type: 'group',
      fields: [{ name: 'name', type: 'text', maxLength: 160 }],
    },
    {
      name: 'seller',
      type: 'group',
      fields: [
        { name: 'nameArabic', type: 'text' },
        { name: 'nameBangla', type: 'text' },
        { name: 'nameEnglish', type: 'text', required: true },
        { name: 'vatNumber', type: 'text' },
        { name: 'address', type: 'textarea', required: true },
        {
          name: 'registrations',
          type: 'array',
          fields: [
            { name: 'type', type: 'text', required: true },
            { name: 'value', type: 'text', required: true },
          ],
        },
      ],
    },
    {
      name: 'buyer',
      type: 'group',
      fields: [
        { name: 'name', type: 'text' },
        { name: 'address', type: 'textarea' },
        { name: 'vatNumber', type: 'text' },
        { name: 'identification', type: 'text' },
      ],
    },
    {
      name: 'serviceBoardDetails',
      type: 'group',
      fields: [
        { name: 'customerName', type: 'text', maxLength: 160 },
        { name: 'customerPhone', type: 'text', maxLength: 40 },
        { name: 'note', type: 'textarea', maxLength: 500 },
      ],
    },
    {
      name: 'items',
      type: 'array',
      required: true,
      minRows: 1,
      fields: [
        { name: 'product', type: 'relationship', relationTo: 'products' },
        { name: 'descriptionEnglish', type: 'text', required: true },
        { name: 'descriptionBangla', type: 'text' },
        { name: 'descriptionArabic', type: 'text' },
        {
          name: 'translations',
          type: 'array',
          fields: [
            { name: 'language', type: 'text', required: true },
            { name: 'name', type: 'text', required: true },
          ],
        },
        { name: 'quantityMilliunits', type: 'number', required: true, min: 1 },
        { name: 'unitPriceMinor', type: 'number', required: true, min: 0 },
        { name: 'priceIncludesVat', type: 'checkbox', required: true },
        {
          name: 'vatCategory',
          type: 'select',
          required: true,
          options: [
            { label: 'Standard rated', value: 'standard' },
            { label: 'Zero rated', value: 'zero' },
            { label: 'Exempt', value: 'exempt' },
          ],
        },
        { name: 'vatRateBps', type: 'number', required: true, min: 0 },
        { name: 'netMinor', type: 'number', required: true, min: 0 },
        { name: 'vatMinor', type: 'number', required: true, min: 0 },
        { name: 'totalMinor', type: 'number', required: true, min: 0 },
        {
          name: 'stock',
          type: 'group',
          fields: [
            { name: 'unitKey', type: 'text' },
            { name: 'unitName', type: 'text' },
            { name: 'piecesPerUnit', type: 'number' },
            { name: 'pieces', type: 'number' },
            { name: 'posted', type: 'checkbox' },
            { name: 'estimated', type: 'checkbox' },
          ],
        },
        {
          name: 'cost',
          type: 'group',
          fields: [
            { name: 'unitCostMinor', type: 'number', min: 0 },
            { name: 'totalCostMinor', type: 'number', min: 0 },
            { name: 'source', type: 'select', options: ['sameUnit', 'allPurchases', 'configured', 'fallback', 'stock', 'purchase', 'missing'] },
            { name: 'stockCostMinor', type: 'number', min: 0 },
          ],
        },
        {
          name: 'commission',
          type: 'group',
          fields: [
            { name: 'rateBps', type: 'number', min: 0, max: 10_000 },
            { name: 'basisMinor', type: 'number', min: 0 },
            { name: 'amountMinor', type: 'number', min: 0 },
          ],
        },
      ],
    },
    { name: 'subtotalMinor', type: 'number', required: true, min: 0 },
    { name: 'vatMinor', type: 'number', required: true, min: 0 },
    { name: 'totalMinor', type: 'number', required: true, min: 0 },
    { name: 'qrPayload', type: 'textarea' },
  ],
}
