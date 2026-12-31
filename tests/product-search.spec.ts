import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { describe, it } from 'node:test'

import type { ProductSummary } from '@/lib/pos-types'
import { allCategories, uncategorized } from '@/lib/product-categories'
import { indexProducts, searchProducts } from '@/lib/product-search'

function product(nameEnglish: string, fields: Partial<ProductSummary> = {}): ProductSummary {
  return {
    id: randomUUID(), active: true, nameEnglish, priceMinor: 1000,
    vatCategory: 'standard', priceIncludesVat: false, ...fields,
  }
}

describe('Product search', () => {
  it('ranks exact names, word prefixes and partial matches while preserving catalog order on Products', () => {
    const entries = indexProducts([
      product('Dark Infrared'), product('Red Cotton Shirt'), product('Red'), product('Red Scarf'),
    ]).entries
    const names = (query: string, order: 'catalog' | 'relevance') =>
      searchProducts(entries, query, allCategories, order).matches.map(({ product }) => product.nameEnglish)
    assert.deepEqual(names(' RED ', 'relevance'), ['Red', 'Red Cotton Shirt', 'Red Scarf', 'Dark Infrared'])
    assert.deepEqual(names('red', 'catalog'), ['Dark Infrared', 'Red Cotton Shirt', 'Red', 'Red Scarf'])
    assert.deepEqual(names('shir   cot-RED', 'relevance'), ['Red Cotton Shirt'])
    assert.equal(searchProducts(entries, 'red', allCategories).canAdd, false)
    assert.equal(searchProducts(entries, 'cot shirt', allCategories).canAdd, true)
    assert.equal(searchProducts(entries, '', allCategories).canAdd, false)
  })

  it('matches multilingual names and combines search with category, including uncategorized and inactive rows', () => {
    const shirt = product('Blue Shirt', {
      category: 'clothing',
      nameArabic: 'قَمِيص أزرق',
      translations: [{ language: 'bn', name: 'নীল শার্ট' }],
    })
    const other = product('Blue Shirt', { active: false })
    const { entries } = indexProducts([shirt, other])
    assert.equal(searchProducts(entries, 'ازرق قميص', allCategories).matches[0].product, shirt)
    assert.equal(searchProducts(entries, 'শার্ট নীল', allCategories).matches[0].product, shirt)
    assert.equal(searchProducts(entries, 'shirt', 'clothing').matches[0].product, shirt)
    assert.equal(searchProducts(entries, 'shirt', uncategorized).matches[0].product, other)
    assert.equal(searchProducts(entries, 'shirt', 'other').matches.length, 0)
    assert.equal(searchProducts(entries, 'shirt', allCategories).matches.length, 2)
  })

  it('requires a full identifier for automatic selection and indexes only sellable barcodes of active products', () => {
    const stocked = product('Cotton', {
      sku: 'SKU-9A23', category: 'clothing', trackStock: true,
      stockUnits: [
        { key: 'piece', name: 'Piece', pieces: 1, buy: true, sell: true, externalCode: '000123' },
        { key: randomUUID(), name: 'Box', pieces: 10, buy: true, sell: true, externalCode: 'BX-002' },
        { key: randomUUID(), name: 'Crate', pieces: 50, buy: true, sell: false, externalCode: '000999' },
      ],
    })
    const { entries, barcodes } = indexProducts([stocked, product('Old', { active: false })])
    const find = (query: string) => searchProducts(entries, query, allCategories)
    assert.equal(find('box cot').matches[0].units.length, 2)
    assert.equal(find('crate').matches.length, 0)
    assert.equal(find('sku9a23').matches[0].product, stocked)
    assert.equal(find('sku-9a23').canAdd, true)
    assert.equal(find('9a23').canAdd, false)
    assert.equal(find('00012').canAdd, false)
    assert.equal(find('000124').matches.length, 0)
    assert.equal(barcodes.get('BX-002')?.unit.name, 'Box')
    assert.equal(barcodes.get('000123')?.unit.name, 'Piece')
    assert.equal(barcodes.get(entries[0].units[0].code)?.product, stocked)
    assert.equal(barcodes.has(entries[1].units[0].code), false)
    assert.equal(barcodes.has('000999'), false)
    const restock = indexProducts([stocked], 'buy')
    assert.equal(restock.barcodes.get('000999')?.unit.name, 'Crate')
    assert.equal(searchProducts(restock.entries, 'crate cotton', allCategories).matches.length, 1)
    assert.equal(searchProducts(entries, 'BX-002', uncategorized).matches.length, 0)
  })

  it('suggests a single typo only when no regular result exists, and never adds it automatically', () => {
    const { entries } = indexProducts([product('Haram Plain', { sku: 'ACME' }), product('Harim')])
    const find = (query: string) => searchProducts(entries, query, allCategories)
    for (const query of ['harma', 'haramx', 'hram', 'harom', 'plain harma']) {
      const result = find(query)
      assert.equal(result.suggestions, true, query)
      assert.equal(result.canAdd, false, query)
      assert.equal(result.matches[0].product.nameEnglish, 'Haram Plain')
    }
    assert.equal(find('harim').suggestions, false)
    assert.equal(find('harim').matches.length, 1)
    assert.equal(find('ham').matches.length, 0)
    assert.equal(find('acne').matches.length, 0)
    assert.equal(find('harma plian').matches.length, 0)
  })
})
