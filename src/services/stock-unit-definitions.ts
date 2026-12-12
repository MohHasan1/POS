import config from '@payload-config'
import { randomUUID } from 'node:crypto'
import { getPayload } from 'payload'

import {
  pieceDefinition, stockUnitDefinitionIdSchema, stockUnitDefinitionIdentity, stockUnitDefinitionSchema,
  type StockUnitDefinitionSummary,
} from '@/lib/stock-unit-definitions'

import { withStockTransaction, type StockRequest } from './stock-ledger'

export async function getStockUnitDefinitions(includeArchived = false): Promise<StockUnitDefinitionSummary[]> {
  const payload = await getPayload({ config })
  const { docs } = await payload.find({
    collection: 'stock-unit-definitions', depth: 0, pagination: false, sort: ['name', 'pieces'],
    where: includeArchived ? undefined : { archived: { equals: false } },
    select: { name: true, pieces: true, archived: true },
  })
  return [pieceDefinition, ...docs.filter(({ id }) => id !== pieceDefinition.id)]
}

export async function requireActiveStockUnitDefinition(id: string, req: StockRequest) {
  const definition = await req.payload.findByID({
    collection: 'stock-unit-definitions', id, req, depth: 0, disableErrors: true,
  })
  if (!definition && id === pieceDefinition.id) {
    return req.payload.create({ collection: 'stock-unit-definitions', req, depth: 0, data: {
      ...pieceDefinition, identity: stockUnitDefinitionIdentity(pieceDefinition.name, pieceDefinition.pieces),
    } })
  }
  if (!definition || definition.archived) throw new Error('Choose an active unit from the unit catalog.')
  return definition
}

export async function createStockUnitDefinition(input: { name: string; pieces: number }) {
  const unit = stockUnitDefinitionSchema.parse(input)
  const identity = stockUnitDefinitionIdentity(unit.name, unit.pieces)
  const pieceIdentity = stockUnitDefinitionIdentity(pieceDefinition.name, pieceDefinition.pieces)
  return withStockTransaction(async (req) => {
    const existing = await req.payload.count({ collection: 'stock-unit-definitions', req, where: { identity: { equals: identity } } })
    if (existing.totalDocs || identity === pieceIdentity) throw new Error('That unit already exists. Restore it if it is archived.')
    return req.payload.create({ collection: 'stock-unit-definitions', req, depth: 0, data: {
      ...unit, id: randomUUID(), identity, archived: false,
    } })
  })
}

export async function setStockUnitDefinitionArchived(id: string, archived: boolean) {
  stockUnitDefinitionIdSchema.parse(id)
  if (id === pieceDefinition.id) throw new Error('The default Piece unit is always available.')
  return withStockTransaction(async (req) => req.payload.update({
    collection: 'stock-unit-definitions', id, req, depth: 0, data: { archived },
  }))
}
