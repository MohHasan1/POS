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

export function calculateLine(line: CalculableLine): CalculatedLine {
  if (!Number.isSafeInteger(line.unitPriceMinor) || line.unitPriceMinor < 0) {
    throw new Error('Unit price must be a non-negative integer in minor units.')
  }
  if (!Number.isSafeInteger(line.quantityMilliunits) || line.quantityMilliunits < 1) {
    throw new Error('Quantity must be a positive integer in thousandths.')
  }

  const vatRateBps = VAT_RATES_BPS[line.vatCategory]
  const enteredMinor = Math.round((line.unitPriceMinor * line.quantityMilliunits) / 1000)

  if (line.priceIncludesVat && vatRateBps > 0) {
    const netMinor = Math.round((enteredMinor * 10_000) / (10_000 + vatRateBps))
    return {
      ...line,
      vatRateBps,
      netMinor,
      vatMinor: enteredMinor - netMinor,
      totalMinor: enteredMinor,
    }
  }

  const vatMinor = Math.round((enteredMinor * vatRateBps) / 10_000)
  return {
    ...line,
    vatRateBps,
    netMinor: enteredMinor,
    vatMinor,
    totalMinor: enteredMinor + vatMinor,
  }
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

export const maxAdjustedTotalMinor = 99_999_999_999

export function applyInvoiceTotal<T extends LineTotals>(lines: T[], targetTotalMinor?: number): T[] {
  if (targetTotalMinor === undefined) return lines
  if (!Number.isSafeInteger(targetTotalMinor) || targetTotalMinor < 0 || targetTotalMinor > maxAdjustedTotalMinor) {
    throw new Error('Enter a valid final total.')
  }

  const original = lines.reduce((sum, line) => sum + BigInt(line.totalMinor), 0n)
  const target = BigInt(targetTotalMinor)
  if (original === target) return lines
  if (original === 0n) throw new Error('Add a priced item before adjusting the total.')

  let originalThrough = 0n
  let adjustedThrough = 0n
  return lines.map((line) => {
    originalThrough += BigInt(line.totalMinor)
    // Round cumulative shares so the lines add up to the exact requested total.
    const next = roundRatio(originalThrough * target, original)
    const gross = next - adjustedThrough
    adjustedThrough = next
    const totalMinor = Number(gross)
    if (totalMinor === line.totalMinor) return line
    const netMinor = Number(roundRatio(gross * 10_000n, 10_000n + BigInt(line.vatRateBps)))
    return { ...line, netMinor, vatMinor: totalMinor - netMinor, totalMinor }
  })
}

export function invoiceLineAdjustmentMinor(line: Pick<CalculatedLine,
  'quantityMilliunits' | 'unitPriceMinor' | 'priceIncludesVat' | 'vatRateBps' | 'totalMinor'>) {
  const entered = Math.round((line.unitPriceMinor * line.quantityMilliunits) / 1_000)
  const originalTotal = line.priceIncludesVat ? entered : entered + Math.round(entered * line.vatRateBps / 10_000)
  return line.totalMinor - originalTotal
}
