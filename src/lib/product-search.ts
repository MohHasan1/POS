import { normalizedTranslations } from './market'
import type { ProductSummary } from './pos-types'
import { allCategories, productCategoryId, uncategorized } from './product-categories'
import { stockUnits } from './stock'

type SaleUnit = ReturnType<typeof stockUnits>[number]
export type ProductSearchEntry = {
  product: ProductSummary
  category: string
  units: SaleUnit[]
  names: string[]
  nameWords: string[]
  words: string[]
  identifiers: string[]
}

export function normalizeProductSearch(value: string) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/[\u0640\u064b-\u065f\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[\p{P}\p{S}\s]+/gu, ' ').trim()
}

export function indexProducts(products: readonly ProductSummary[], purpose: 'sell' | 'buy' = 'sell') {
  const entries: ProductSearchEntry[] = []
  const barcodes = new Map<string, { product: ProductSummary; unit: SaleUnit }>()
  for (const product of products) {
    const units = stockUnits(product).filter((unit) => unit[purpose])
    const translations = normalizedTranslations(product.translations, { ar: product.nameArabic, bn: product.nameBangla })
    const names = [product.nameEnglish, ...translations.map(({ name }) => name)].map(normalizeProductSearch)
    const nameWords = names.flatMap((name) => name.split(' '))
    const unitWords = product.trackStock ? units.flatMap(({ name }) => normalizeProductSearch(name).split(' ')) : []
    const identifiers = [product.sku, ...units.flatMap(({ code, externalCode }) => [code, externalCode])]
      .flatMap((value) => value ? [normalizeProductSearch(value).replaceAll(' ', '')] : [])
      .filter(Boolean)
    for (const unit of units) {
      if (!product.active) continue
      barcodes.set(unit.code, { product, unit })
      if (unit.externalCode) barcodes.set(unit.externalCode.trim().toUpperCase(), { product, unit })
    }
    entries.push({
      product, units, names, nameWords, identifiers,
      category: productCategoryId(product.category) ?? uncategorized,
      words: [...nameWords, ...unitWords],
    })
  }
  return { entries, barcodes }
}

// A single insertion, deletion, substitution or adjacent swap. Identifiers never use this path.
function oneTypo(query: string, word: string) {
  if (Math.abs(query.length - word.length) > 1) return false
  let i = 0
  while (i < query.length && i < word.length && query[i] === word[i]) i++
  if (query.length !== word.length) {
    const [shorter, longer] = query.length < word.length ? [query, word] : [word, query]
    return shorter.slice(i) === longer.slice(i + 1)
  }
  return query.slice(i + 1) === word.slice(i + 1) ||
    (query[i] === word[i + 1] && query[i + 1] === word[i] && query.slice(i + 2) === word.slice(i + 2))
}

function matchesTypo(words: string[], terms: string[]) {
  const missing = terms.filter((term) => !words.some((word) => word.includes(term)))
  if (missing.length !== 1 || missing[0].length < 4 || /\d/.test(missing[0])) return false
  return words.some((word) => oneTypo(missing[0], word))
}

export function searchProducts(entries: readonly ProductSearchEntry[], input: string, category: string, order: 'relevance' | 'catalog' = 'relevance') {
  const query = normalizeProductSearch(input)
  const candidates = category === allCategories ? entries : entries.filter((entry) => entry.category === category)
  if (!query) return { matches: candidates, suggestions: false, canAdd: false }
  const terms = query.split(' ')
  const compact = terms.join('')
  const exact: ProductSearchEntry[] = []
  const prefixes: ProductSearchEntry[] = []
  const partial: ProductSearchEntry[] = []
  const ordered: ProductSearchEntry[] = []
  let uniqueMatchCanAdd = false
  for (const entry of candidates) {
    const { names, words, identifiers } = entry
    const exactId = identifiers.includes(compact)
    const nameMatch = terms.every((term) => words.some((word) => word.includes(term)))
    if (!exactId && !nameMatch && !identifiers.some((id) => id.includes(compact))) continue
    uniqueMatchCanAdd = nameMatch || entry.product.sku?.trim().toUpperCase() === input.trim().toUpperCase()
    if (order === 'catalog') ordered.push(entry)
    else if (exactId || names.includes(query)) exact.push(entry)
    else if (terms.every((term) => words.some((word) => word.startsWith(term))) ||
      identifiers.some((id) => id.startsWith(compact))) prefixes.push(entry)
    else partial.push(entry)
  }
  const matches = order === 'relevance' ? [...exact, ...prefixes, ...partial] : ordered
  if (matches.length) return { matches, suggestions: false, canAdd: matches.length === 1 && uniqueMatchCanAdd }
  const suggestions = terms.some((word) => word.length >= 4)
    ? candidates.filter(({ nameWords }) => matchesTypo(nameWords, terms))
    : []
  return { matches: suggestions, suggestions: suggestions.length > 0, canAdd: false }
}
