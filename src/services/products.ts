import config from '@payload-config'
import { randomUUID } from 'node:crypto'
import { getPayload } from 'payload'

import { baseStockUnit, stockUnitSizeSchema } from '@/lib/stock'
import type { Product } from '@/payload-types'
import { withStockTransaction } from './stock-ledger'

export type ProductInput = Pick<
  Product,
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
    pagination: false,
    sort: 'nameEnglish',
    where: includeInactive ? undefined : { active: { equals: true } },
  })

  return result.docs
}

type CreateProductInput = ProductInput & Pick<Product, 'trackStock'> & {
  initialStockUnit?: { name: string; pieces: number }
}

export async function createProduct({
  trackStock = false, initialStockUnit, unitCostMinor, ...data
}: CreateProductInput): Promise<Product> {
  const size = trackStock ? stockUnitSizeSchema.parse(initialStockUnit ?? { name: 'Piece', pieces: 1 }) : null
  const payload = await getPayload({ config })
  return payload.create({
    collection: 'products',
    data: {
      ...data,
      active: true,
      trackStock,
      ...(!trackStock && { unitCostMinor: unitCostMinor ?? 0 }),
      stockUnits: size
        ? [{ key: size.pieces === 1 ? baseStockUnit : randomUUID(), ...size, buy: true, sell: true, priceMinor: data.priceMinor }]
        : undefined,
    },
  })
}

export async function updateProduct(id: string, { priceMinor, unitCostMinor, ...data }: ProductInput): Promise<Product> {
  return withStockTransaction(async (req) => {
    const product = await req.payload.findByID({ collection: 'products', id, req, depth: 0 })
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
