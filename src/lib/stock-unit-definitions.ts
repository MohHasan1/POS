import { z } from 'zod'

import type { Dictionary } from './localization'

export const pieceDefinition = { id: 'piece', name: 'Piece', pieces: 1, archived: false } as const
export const stockUnitDefinitionIdSchema = z.union([z.literal(pieceDefinition.id), z.uuid()])
export const stockUnitDefinitionSchema = z.object({
  name: z.string().trim().min(1).max(60),
  pieces: z.int().min(1).max(100_000),
})

export type StockUnitDefinitionSummary = { id: string; name: string; pieces: number; archived: boolean }

export function stockUnitDefinitionIdentity(name: string, pieces: number) {
  return JSON.stringify([name.trim().toLowerCase(), pieces])
}

export function stockUnitLabel(name: string, pieces: number, piecesLabel: string) {
  return pieces === 1 ? name : `${name} (${pieces} ${piecesLabel.toLocaleLowerCase()})`
}

export function stockPricePerUnit(label: string, unit: string, dictionary: Dictionary) {
  return dictionary.stock.pricePerNamedUnit.replace('{price}', label).replace('{unit}', unit)
}
