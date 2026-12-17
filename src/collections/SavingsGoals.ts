import { randomUUID } from 'node:crypto'
import type { CollectionConfig } from 'payload'

export const SavingsGoals: CollectionConfig = {
  slug: 'savings-goals',
  admin: { useAsTitle: 'name' },
  access: { create: () => false, update: () => false, delete: () => false, read: () => false },
  fields: [
    { name: 'id', type: 'text', required: true, defaultValue: () => randomUUID() },
    { name: 'requestId', type: 'text', required: true, unique: true },
    { name: 'name', type: 'text', required: true, maxLength: 160 },
    {
      name: 'sourceKind',
      type: 'select',
      required: true,
      options: ['custom', 'expense', 'recurringBill', 'payroll', 'payable', 'person'],
    },
    { name: 'sourceId', type: 'text', index: true },
    { name: 'sourcePeriod', type: 'text', maxLength: 10 },
    { name: 'targetMinor', type: 'number', min: 1 },
    { name: 'targetSetAt', type: 'date' },
    { name: 'startsOn', type: 'text', required: true, maxLength: 10 },
    { name: 'dueOn', type: 'text', required: true, maxLength: 10 },
    { name: 'countryCode', type: 'text', required: true, index: true },
    { name: 'currencyCode', type: 'text', required: true },
    { name: 'currencyMinorUnitDigits', type: 'number', required: true },
    { name: 'timeZone', type: 'text', required: true },
    { name: 'closedAt', type: 'date' },
  ],
}

export const SavingsEntries: CollectionConfig = {
  slug: 'savings-entries',
  access: { create: () => false, update: () => false, delete: () => false, read: () => false },
  fields: [
    { name: 'id', type: 'text', required: true, defaultValue: () => randomUUID() },
    { name: 'requestId', type: 'text', required: true, unique: true },
    { name: 'goal', type: 'relationship', relationTo: 'savings-goals', required: true, index: true },
    { name: 'businessDate', type: 'text', required: true, maxLength: 10 },
    { name: 'deltaMinor', type: 'number', required: true },
    { name: 'priorSavings', type: 'checkbox' },
    { name: 'note', type: 'text', maxLength: 500 },
  ],
}
