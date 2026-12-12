export type VatCategory = 'standard' | 'zero' | 'exempt'

export const VAT_RATES_BPS: Record<VatCategory, number> = {
  standard: 1500,
  zero: 0,
  exempt: 0,
}

export type CalculableLine = {
  priceIncludesVat: boolean
  quantityMilliunits: number
  unitPriceMinor: number
  vatCategory: VatCategory
}

export type CalculatedLine = CalculableLine & {
  netMinor: number
  totalMinor: number
  vatMinor: number
  vatRateBps: number
}

export function calculateLine(line: CalculableLine, lineSubtotalMinor?: number): CalculatedLine {
  if (!Number.isSafeInteger(line.unitPriceMinor) || line.unitPriceMinor < 0) {
    throw new Error('Unit price must be a non-negative integer in minor units.')
  }
  if (!Number.isSafeInteger(line.quantityMilliunits) || line.quantityMilliunits < 1) {
    throw new Error('Quantity must be a positive integer in thousandths.')
  }

  const vatRateBps = VAT_RATES_BPS[line.vatCategory]
  const enteredMinor = Math.round((line.unitPriceMinor * line.quantityMilliunits) / 1000)

  const includesVat = line.priceIncludesVat && vatRateBps > 0
  const netMinor = includesVat ? Math.round((enteredMinor * 10_000) / (10_000 + vatRateBps)) : enteredMinor
  const vatMinor = includesVat ? enteredMinor - netMinor : Math.round((netMinor * vatRateBps) / 10_000)
  const calculated = { ...line, vatRateBps, netMinor, vatMinor, totalMinor: netMinor + vatMinor }
  if (lineSubtotalMinor === undefined) return calculated
  if (!Number.isSafeInteger(lineSubtotalMinor) || lineSubtotalMinor < 0 || lineSubtotalMinor > maxAdjustedSubtotalMinor) {
    throw new Error('Enter a valid line total.')
  }
  return withLineSubtotal(calculated, lineSubtotalMinor)
}

export function calculateInvoiceTotals(lines: CalculatedLine[]) {
  return lines.reduce(
    (totals, line) => ({
      subtotalMinor: totals.subtotalMinor + line.netMinor,
      vatMinor: totals.vatMinor + line.vatMinor,
      totalMinor: totals.totalMinor + line.totalMinor,
    }),
    { subtotalMinor: 0, vatMinor: 0, totalMinor: 0 },
  )
}

type LineTotals = Pick<CalculatedLine, 'netMinor' | 'vatMinor' | 'totalMinor' | 'vatRateBps'>

function roundRatio(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator
}

function withLineSubtotal<T extends LineTotals>(line: T, netMinor: number): T {
  if (netMinor === line.netMinor) return line
  const vatMinor = Number(roundRatio(BigInt(netMinor) * BigInt(line.vatRateBps), 10_000n))
  return { ...line, netMinor, vatMinor, totalMinor: netMinor + vatMinor }
}

export const maxAdjustedSubtotalMinor = 99_999_999_999

export function applyInvoiceSubtotal<T extends LineTotals>(lines: T[], targetSubtotalMinor?: number): T[] {
  if (targetSubtotalMinor === undefined) return lines
  if (!Number.isSafeInteger(targetSubtotalMinor) || targetSubtotalMinor < 0 || targetSubtotalMinor > maxAdjustedSubtotalMinor) {
    throw new Error('Enter a valid subtotal.')
  }

  const original = lines.reduce((sum, line) => sum + BigInt(line.netMinor), 0n)
  const target = BigInt(targetSubtotalMinor)
  if (original === target) return lines
  if (original === 0n) throw new Error('Add a priced item before adjusting the total.')

  let originalThrough = 0n
  let adjustedThrough = 0n
  return lines.map((line) => {
    originalThrough += BigInt(line.netMinor)
    // Round cumulative shares so the lines add up to the exact requested subtotal.
    const next = roundRatio(originalThrough * target, original)
    const net = next - adjustedThrough
    adjustedThrough = next
    return withLineSubtotal(line, Number(net))
  })
}

export function invoiceLineAdjustmentMinor(line: Pick<CalculatedLine,
  'quantityMilliunits' | 'unitPriceMinor' | 'priceIncludesVat' | 'vatRateBps' | 'totalMinor'>) {
  const entered = Math.round((line.unitPriceMinor * line.quantityMilliunits) / 1_000)
  const originalTotal = line.priceIncludesVat ? entered : entered + Math.round(entered * line.vatRateBps / 10_000)
  return line.totalMinor - originalTotal
}
