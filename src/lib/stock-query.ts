import { z } from 'zod'

import { stockLevels } from './stock'
import { allCategories, uncategorized } from './product-categories'

export function stockQuery(params: { level?: string; page?: string; person?: string; q?: string; category?: string; inactive?: string }) {
  return {
    showInactive: params.inactive === '1',
    page: z.coerce.number().int().min(1).max(100_000).catch(1).parse(params.page),
    person: z.uuid().safeParse(params.person).data,
    search: z.string().trim().max(120).catch('').parse(params.q),
    level: z.enum(stockLevels).catch('allStock').parse(params.level),
    category: z.union([z.uuid(), z.literal(allCategories), z.literal(uncategorized)]).catch(allCategories).parse(params.category),
  }
}

export function stockHref(path: string, filters: { date?: string; page?: number; person?: string; search?: string; level?: string; history?: 'deleted' | 'cost-corrections'; category?: string; showInactive?: boolean }) {
  const params = new URLSearchParams()
  if (filters.showInactive) params.set('inactive', '1')
  if (filters.date) params.set('date', filters.date)
  if (filters.page && filters.page > 1) params.set('page', String(filters.page))
  if (filters.person) params.set('person', filters.person)
  if (filters.search) params.set('q', filters.search)
  if (filters.level && filters.level !== 'allStock') params.set('level', filters.level)
  if (filters.history) params.set('history', filters.history)
  if (filters.category && filters.category !== allCategories) params.set('category', filters.category)
  return params.size ? path + '?' + params : path
}

export function stockPaymentDate(value: string | undefined, today: string) {
  const date = z.iso.date().safeParse(value).data
  return date && date <= today ? date : today
}
