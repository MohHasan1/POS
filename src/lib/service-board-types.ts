import type { ProductSummary } from './pos-types'
import type { MarketProfile, SecondaryLanguage } from './market'
import type { InvoicePaymentStatus } from './money-types'
import type { CashBalances } from './cash'

export type ServiceBoardCard = {
  customerName?: string
  customerPhone?: string
  employeeName?: string
  entrySource?: 'live' | 'paperBackfill'
  externalReference?: string
  invoiceId: string
  creditNoteId?: string
  invoiceNumber: string
  issuedAt: string
  issuedAtPrecision?: 'dateOnly' | 'exact' | null
  note?: string
  paidMinor: number
  paymentStatus: InvoicePaymentStatus
  productId: string
  quantityMilliunits: number
  stockUnitName?: string
  remainingMinor: number
  totalMinor: number
  unitPriceMinor: number
}

export type ServiceBoardColumn = {
  cards: ServiceBoardCard[]
  product: ProductSummary
  summary: {
    todayQuantityMilliunits: number
    todayRevenueMinor: number
  }
}

export type ServiceBoardSummary = {
  allSalesTodayMinor: number
  creditsMinor?: number
  distinctVisits: number
  mostPopularService?: {
    nameArabic?: string
    nameBangla?: string
    nameEnglish: string
    productId: string
    quantityMilliunits: number
  }
  moneyReceivedMinor: number
  refundsPaidMinor?: number
  moneyToReceiveMinor: number
  visibleServiceRevenueMinor: number
}

export type ServiceBoardView = {
  columns: ServiceBoardColumn[]
  market: MarketProfile
  secondaryLanguage: SecondaryLanguage
  summary: ServiceBoardSummary
}

export type SalesPeriodMetric = {
  averageMinor: number
  invoiceCount: number
  creditsMinor?: number
  totalMinor: number
}

export type DashboardSalesPeriod = SalesPeriodMetric & { netMinor: number }

export type TopServiceMetric = {
  nameArabic?: string
  nameBangla?: string
  nameEnglish: string
  quantityMilliunits: number
  revenueMinor: number
}

export type SalesDashboard = {
  allTime: DashboardSalesPeriod
  month: DashboardSalesPeriod
  moneyPaidMinor: number
  moneyReceivedMinor: number
  moneyToPayMinor: number
  moneyToReceiveMinor: number
  today: DashboardSalesPeriod
  todayReceipts: CashBalances
  todayMoneyOut?: import('./money-out').MoneyOut
  todayPayments: {
    expensesMinor: number
    totalMinor: number
    byAccount: CashBalances
    refunds?: CashBalances
    salesPaymentAdjustments?: CashBalances
  }
  topServices: TopServiceMetric[]
  year: DashboardSalesPeriod
  market: MarketProfile
  secondaryLanguage: SecondaryLanguage
}
