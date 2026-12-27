import { baseStockUnit, maxStockPieces } from './stock'

export type StockCountMode = 'set' | 'add' | 'remove'
export type StockCountDraft = {
  mode: StockCountMode
  quantity: string
  unitKey: string
}

export function stockCountDraft(mode: StockCountMode, onHand: number): StockCountDraft {
  return {
    mode,
    quantity: mode === 'set' && onHand >= 0 ? String(onHand) : '',
    unitKey: baseStockUnit,
  }
}

export function previewStockCount(onHand: number, draft: StockCountDraft, piecesPerUnit: number) {
  const { mode, quantity } = draft
  if (!quantity.trim()) return { status: 'empty' } as const
  const amount = Number(quantity)
  if (!Number.isSafeInteger(amount) || amount < 0 || (mode !== 'set' && (amount === 0 || piecesPerUnit < 1))) {
    return { status: 'invalid' } as const
  }
  const pieces = amount * piecesPerUnit
  const countedPieces = mode === 'set' ? amount : mode === 'add' ? onHand + pieces : onHand - pieces
  if (countedPieces < 0) return { status: mode === 'remove' ? 'insufficient' : 'belowZero' } as const
  if (!Number.isSafeInteger(countedPieces) || countedPieces > maxStockPieces) return { status: 'invalid' } as const
  if (countedPieces === onHand) return { status: 'unchanged' } as const
  return { status: 'ready', countedPieces, change: countedPieces - onHand } as const
}

export type StockCountPreview = ReturnType<typeof previewStockCount>
