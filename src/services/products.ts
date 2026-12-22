import config from '@payload-config'
import { randomUUID } from 'node:crypto'
import { getPayload } from 'payload'

import { pieceDefinition, stockUnitDefinitionIdSchema } from '@/lib/stock-unit-definitions'
import { productCategoryId } from '@/lib/product-categories'
import type { Product } from '@/payload-types'
import { requireProductCategory } from './product-categories'
import { withStockTransaction } from './stock-ledger'
import { requireActiveStockUnitDefinition } from './stock-unit-definitions'

export type ProductInput = Pick<
  Product,
  | 'category'
  | 'internalInfo'
  | 'nameArabic'
  | 'nameBangla'
  | 'nameEnglish'
  | 'priceIncludesVat'
  | 'priceMinor'
  | 'sku'
  | 'translations'
  | 'unitCostMinor'
  | 'vatCategory'
>

export async function getProducts(includeInactive = false): Promise<Product[]> {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: 'products',
    depth: 0,
    pagination: false,
    sort: 'nameEnglish',
    where: includeInactive ? undefined : { active: { equals: true } },
  })

  return result.docs
}

type CreateProductInput = ProductInput & Pick<Product, 'trackStock'> & {
  initialStockUnitId?: string
}

export async function createProduct({
  trackStock = false, initialStockUnitId = pieceDefinition.id, unitCostMinor, ...data
}: CreateProductInput): Promise<Product> {
  if (!trackStock && !data.category) {
    const payload = await getPayload({ config })
    return payload.create({
      collection: 'products', depth: 0,
      data: { ...data, active: true, trackStock: false, unitCostMinor: unitCostMinor ?? 0 },
    })
  }
  return withStockTransaction(async (req) => {
    const categoryId = productCategoryId(data.category)
    if (categoryId) await requireProductCategory(categoryId, req)
    if (trackStock) {
      const definitionId = stockUnitDefinitionIdSchema.parse(initialStockUnitId)
      const definition = await requireActiveStockUnitDefinition(definitionId, req)
      return req.payload.create({ collection: 'products', req, depth: 0, data: {
        ...data, category: categoryId, active: true, trackStock: true,
        stockUnits: [{ key: definition.id === pieceDefinition.id ? pieceDefinition.id : randomUUID(),
          definition: definition.id, name: definition.name, pieces: definition.pieces,
          buy: true, sell: true, priceMinor: data.priceMinor }],
      } })
    }
    return req.payload.create({
      collection: 'products', req, depth: 0,
      data: { ...data, category: categoryId, active: true, trackStock: false, unitCostMinor: unitCostMinor ?? 0 },
    })
  })
}

export async function updateProduct(id: string, { priceMinor, unitCostMinor, ...data }: ProductInput): Promise<Product> {
  return withStockTransaction(async (req) => {
    const product = await req.payload.findByID({ collection: 'products', id, req, depth: 0 })
    const categoryId = productCategoryId(data.category)
    if (categoryId && categoryId !== productCategoryId(product.category)) await requireProductCategory(categoryId, req)
    return req.payload.update({
      collection: 'products',
      id,
      req,
      data: product.trackStock ? data : { ...data, priceMinor, unitCostMinor: unitCostMinor ?? 0 },
    })
  })
}

export async function setProductActive(id: string, active: boolean): Promise<Product> {
  const payload = await getPayload({ config })
  return payload.update({ collection: 'products', id, data: { active } })
}
