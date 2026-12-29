import type { MoneyPayment } from '@/payload-types'
import { toMarketDateInput } from './calendar'
import type { MarketProfile } from './market'

export function canMoveSalePayment(payment: MoneyPayment, saleDate: string, market: MarketProfile) {
  return payment.status === 'confirmed' && !payment.receiptVoucher && !payment.paymentGroupId &&
    toMarketDateInput(payment.paymentDate, market) === saleDate
}

export type SaleDateChange = {
  invoiceId: string
  originalDate: string
  saleDate: string
  paymentIds: string[]
}
