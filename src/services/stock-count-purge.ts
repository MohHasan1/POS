import config from '@payload-config'
import { getPayload, type Payload, type Where } from 'payload'
import { z } from 'zod'

import { withStockTransaction, type StockRequest } from './stock-ledger'

const purgeSchema = z.object({ productId: z.uuid(), movementId: z.uuid().optional() })
export type CountPurgeInput = z.input<typeof purgeSchema>

export async function assertCountRequestAvailable(req: StockRequest, id: string) {
  if (await req.payload.findByID({ collection: 'stock-count-purges', req, id, depth: 0, disableErrors: true })) {
    throw new Error('This stock adjustment was previously recorded and permanently removed from history.')
  }
}

async function purgeCandidates(payload: Payload, productId: string, req?: StockRequest, movementId?: string) {
  const where: Where = {
    product: { equals: productId }, kind: { equals: 'count' }, historyDeletedAt: { exists: true },
    remainingPieces: { equals: 0 }, remainingCostMinor: { equals: 0 },
    purchase: { exists: false }, invoice: { exists: false }, creditNote: { exists: false },
    ...(movementId && { id: { equals: movementId } }),
  }
  const { docs } = await payload.find({ collection: 'stock-movements', req, depth: 0, pagination: false, where })
  const candidates = new Set(docs.map(({ id }) => id))
  const references = new Map<string, Set<string>>()
  const ids = [...candidates]
  for (let offset = 0; offset < ids.length; offset += 100) {
    const batch = ids.slice(offset, offset + 100)
    const keys = new Set(batch)
    for (let page = 1; ; page++) {
      const result = await payload.find({
        collection: 'stock-movements', req, depth: 0, limit: 100, page, sort: 'id',
        where: { 'allocations.lotId': { in: batch } },
        select: { allocations: true },
      })
      for (const owner of result.docs) {
        for (const allocation of owner.allocations ?? []) {
          if (!keys.has(allocation.lotId)) continue
          const owners = references.get(allocation.lotId) ?? new Set<string>()
          owners.add(owner.id)
          references.set(allocation.lotId, owners)
        }
      }
      if (!result.hasNextPage) break
    }
  }
  const individual = ids.filter((id) => ![...references.get(id) ?? []].some((owner) => owner !== id))
  // A count can only be removed if all movements referencing its lot are also removed.
  // Propagate blocked dependencies until the candidate set is stable.
  let changed = true
  while (changed) {
    changed = false
    for (const id of candidates) {
      if ([...references.get(id) ?? []].some((owner) => !candidates.has(owner))) {
        candidates.delete(id)
        changed = true
      }
    }
  }
  return { ids: [...candidates], individual }
}

export async function getCountPurgeCandidates(productId: string) {
  return purgeCandidates(await getPayload({ config }), productId)
}

export async function purgeCountHistory(input: CountPurgeInput) {
  const { productId, movementId } = purgeSchema.parse(input)
  return withStockTransaction(async (req) => {
    const { payload } = req
    const { ids } = await purgeCandidates(payload, productId, req, movementId)
    if (movementId && !ids.length) {
      const previous = await payload.findByID({ collection: 'stock-count-purges', req, id: movementId, depth: 0, disableErrors: true })
      if (previous) return 0
      throw new Error('This count still has stock or is referenced by other stock movements.')
    }
    for (const id of ids) {
      await payload.create({ collection: 'stock-count-purges', req, data: { id } })
    }
    for (let offset = 0; offset < ids.length; offset += 100) {
      const batch = ids.slice(offset, offset + 100)
      const corrections = await payload.delete({ collection: 'stock-cost-corrections', req, where: { lotId: { in: batch } } })
      if (corrections.errors.length) throw new Error(corrections.errors[0].message)
      const deleted = await payload.delete({ collection: 'stock-movements', req, where: { id: { in: batch } } })
      if (deleted.errors.length || deleted.docs.length !== batch.length) throw new Error('Unable to remove the selected count history.')
    }
    return ids.length
  })
}
