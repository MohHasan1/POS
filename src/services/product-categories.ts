import config from '@payload-config'
import { randomUUID } from 'node:crypto'
import { getPayload, type Payload } from 'payload'
import { z } from 'zod'

import { categoryIdentity, categoryNameSchema, type ProductCategorySummary } from '@/lib/product-categories'

import { withStockTransaction, type StockRequest } from './stock-ledger'

export async function getProductCategories(req?: StockRequest): Promise<ProductCategorySummary[]> {
  const payload = req?.payload ?? await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'product-categories', req, depth: 0, pagination: false, sort: ['name', 'id'],
    select: { name: true, archived: true },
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

async function checkIdentity(payload: Payload, identity: string, req: StockRequest, id?: string) {
  const { totalDocs } = await payload.count({
    collection: 'product-categories', req,
    where: { identity: { equals: identity }, ...(id && { id: { not_equals: id } }) },
  })
  if (totalDocs) throw new Error('A category with this name already exists.')
}

export async function saveProductCategory(input: { id?: string; name: string }) {
  const id = z.uuid().optional().parse(input.id)
  const name = categoryNameSchema.parse(input.name)
  const identity = categoryIdentity(name)
  return withStockTransaction(async (req) => {
    const { payload } = req
    await checkIdentity(payload, identity, req, id)
    if (id) return payload.update({ collection: 'product-categories', id, req, depth: 0, data: { name, identity } })
    return payload.create({ collection: 'product-categories', req, depth: 0, data: { id: randomUUID(), name, identity, archived: false } })
  })
}

export async function setProductCategoryArchived(id: string, archived: boolean) {
  return withStockTransaction(async (req) => req.payload.update({
    collection: 'product-categories', id: z.uuid().parse(id), req, depth: 0,
    data: { archived: z.boolean().parse(archived) },
  }))
}
