import type { MarketProfile } from './market'
import { decimalToMinor, formatMoney, minorToDecimal } from './money'

/** Four extra decimal places beyond the currency's accounting precision. */
const stockCostExtraDigits = 4
export const stockCostRateScale = 10 ** stockCostExtraDigits

type CostMarket = Pick<MarketProfile, 'currencyCode' | 'currencySymbol' | 'minorUnitDigits'>

export function parseStockCostRate(value: string, market: CostMarket) {
  return decimalToMinor(value, { minorUnitDigits: market.minorUnitDigits + stockCostExtraDigits })
}

export function stockCostRateSubminor(amountMinor: number, amountSubminor?: number | null) {
  return amountSubminor ?? amountMinor * stockCostRateScale
}

/** Round a unit rate only after applying the full quantity. */
export function stockRateTotal(amountMinor: number, amountSubminor: number | null | undefined, quantity: number, piecesPerUnit = 1) {
  const numerator = BigInt(stockCostRateSubminor(amountMinor, amountSubminor)) * BigInt(quantity)
  const denominator = BigInt(stockCostRateScale) * BigInt(piecesPerUnit)
  return Number((numerator + denominator / 2n) / denominator)
}

export function stockRateSnapshot(subminor: number) {
  return {
    amountMinor: stockRateTotal(0, subminor, 1),
    ...(subminor % stockCostRateScale !== 0 && { amountSubminor: subminor }),
  }
}

export function stockRateDecimal(amountMinor: number, amountSubminor: number | null | undefined, market: CostMarket) {
  if (amountSubminor == null || amountSubminor % stockCostRateScale === 0) {
    return minorToDecimal(stockCostRateSubminor(amountMinor, amountSubminor) / stockCostRateScale, market)
  }
  return minorToDecimal(amountSubminor, { minorUnitDigits: market.minorUnitDigits + stockCostExtraDigits }).replace(/0+$/, '')
}

export function formatStockRate(amountMinor: number, amountSubminor: number | null | undefined, market: CostMarket, locale = 'en') {
  const decimal = stockRateDecimal(amountMinor, amountSubminor, market)
  const digits = decimal.split('.')[1]?.length ?? 0
  const precision = Math.max(market.minorUnitDigits, digits)
  const scaled = stockCostRateSubminor(amountMinor, amountSubminor) / 10 ** (market.minorUnitDigits + stockCostExtraDigits - precision)
  return formatMoney(scaled, { ...market, minorUnitDigits: precision }, locale)
}
