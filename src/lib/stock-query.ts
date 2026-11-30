import { z } from 'zod'

import { stockLevels } from './stock'

export function stockQuery(params: { level?: string; page?: string; person?: string; q?: string }) {
  return {
    page: z.coerce.number().int().min(1).max(100_000).catch(1).parse(params.page),
    person: z.uuid().safeParse(params.person).data,
    search: z.string().trim().max(120).catch('').parse(params.q),
    level: z.enum(stockLevels).catch('allStock').parse(params.level),
  }
}

export function stockHref(path: string, filters: { date?: string; page?: number; person?: string; search?: string; level?: string }) {
  const params = new URLSearchParams()
  if (filters.date) params.set('date', filters.date)
  if (filters.page && filters.page > 1) params.set('page', String(filters.page))
  if (filters.person) params.set('person', filters.person)
  if (filters.search) params.set('q', filters.search)
  if (filters.level && filters.level !== 'allStock') params.set('level', filters.level)
  return params.size ? path + '?' + params : path
}

export function stockPaymentDate(value: string | undefined, today: string) {
  const date = z.iso.date().safeParse(value).data
  return date && date <= today ? date : today
}
