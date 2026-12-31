import { checkedStockAmount, purchaseLineTotal, type StockChargeInput } from './stock'

type ChargeLine = {
  productId: string
  quantity: number
  piecesPerUnit: number
}

type StockCostLine = {
  quantity: number
  unitPriceMinor: number
  lineTotalMinor?: number | null
  excludedVatMinor: number
  chargeMinor?: number | null
}

export function purchaseStockCost(line: StockCostLine) {
  return checkedStockAmount(purchaseLineTotal(line) - line.excludedVatMinor + (line.chargeMinor ?? 0))
}

// Each product gets an equal share, even when purchased in several units.
// Within a product, distribute its share by physical pieces.
export function allocateStockCharges(lines: ChargeLine[], charges: readonly Pick<StockChargeInput, 'amountMinor' | 'productId'>[]) {
  const groups = new Map<string, { index: number; pieces: number }[]>()
  for (const [index, line] of lines.entries()) {
    const group = groups.get(line.productId) ?? []
    group.push({ index, pieces: line.quantity * line.piecesPerUnit })
    groups.set(line.productId, group)
  }
  let shared = 0
  const specific = new Map<string, number>()
  for (const { productId, amountMinor } of charges) {
    if (!productId) shared += amountMinor
    else {
      if (!groups.has(productId)) throw new Error('Choose a product on this purchase for each product charge.')
      specific.set(productId, (specific.get(productId) ?? 0) + amountMinor)
    }
  }
  checkedStockAmount(charges.reduce((sum, row) => sum + row.amountMinor, 0))
  const result = lines.map(() => 0)
  if (!groups.size) return result
  const base = Math.floor(shared / groups.size)
  let remainder = shared % groups.size
  for (const [id, group] of groups) {
    const amount = base + (remainder > 0 ? 1 : 0) + (specific.get(id) ?? 0)
    if (remainder > 0) remainder--
    if (!amount) continue
    const totalPieces = group.reduce((sum, row) => sum + BigInt(row.pieces), 0n)
    if (totalPieces <= 0n) throw new Error('Enter a positive quantity for each product.')
    const shares = group.map(({ pieces, index }) => {
      const part = BigInt(amount) * BigInt(pieces)
      result[index] = Number(part / totalPieces)
      return { index, remainder: part % totalPieces }
    })
    const leftover = amount - group.reduce((sum, row) => sum + result[row.index], 0)
    shares.sort((a, b) => Number(b.remainder - a.remainder) || a.index - b.index)
    for (const { index } of shares.slice(0, leftover)) result[index]++
  }
  return result
}
