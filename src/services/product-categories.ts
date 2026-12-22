import config from '@payload-config'
import { randomUUID } from 'node:crypto'
import { getPayload } from 'payload'
import { z } from 'zod'

import { categoryIdentity, saveCategorySchema, type ProductCategorySummary, type SaveProductCategoryInput } from '@/lib/product-categories'

import { withStockTransaction, type StockRequest } from './stock-ledger'

export async function getProductCategories(req?: StockRequest): Promise<ProductCategorySummary[]> {
  const payload = req?.payload ?? await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'product-categories', req, depth: 0, pagination: false, sort: ['name', 'id'],
    select: { name: true, archived: true, code: true, description: true },
  })
  return docs
}

export async function requireProductCategory(id: string, req: StockRequest) {
  const category = await req.payload.findByID({
    collection: 'product-categories', id: z.uuid().parse(id), req, depth: 0, disableErrors: true,
  })
  if (!category || category.archived) throw new Error('Choose an active product category.')
  return category
}

export async function saveProductCategory(input: SaveProductCategoryInput) {
  const { id, ...fields } = saveCategorySchema.parse(input)
  const identity = categoryIdentity(fields.name)
  return withStockTransaction(async (req) => {
    const { payload } = req
    const { totalDocs } = await payload.count({
      collection: 'product-categories', req,
      where: {
        or: [{ identity: { equals: identity } }, ...(fields.code ? [{ code: { equals: fields.code } }] : [])],
        ...(id && { id: { not_equals: id } }),
      },
    })
    if (totalDocs) throw new Error('A category with this name or code already exists.')
    const data = { ...fields, identity }
    if (id) return payload.update({ collection: 'product-categories', id, req, depth: 0, data })
    return payload.create({ collection: 'product-categories', req, depth: 0, data: { id: randomUUID(), ...data, archived: false } })
  })
}

export async function setProductCategoryArchived(id: string, archived: boolean) {
  return withStockTransaction(async (req) => req.payload.update({
    collection: 'product-categories', id: z.uuid().parse(id), req, depth: 0,
    data: { archived: z.boolean().parse(archived) },
  }))
}
