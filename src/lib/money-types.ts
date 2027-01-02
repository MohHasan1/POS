import type { MarketProfile } from './market'
import type { MoneyAccount, MoneyAddition, MoneyPayment, MoneyPerson } from '@/payload-types'
import type { CashAccount } from './cash'

export type MoneyDirection = 'owedToUs' | 'weOwe'
export type MoneyKind = MoneyAccount['kind']
export type MoneyPaymentMethod = 'bank_transfer' | 'cash' | 'cheque' | 'other'
export type MoneyDerivedStatus = 'open' | 'overdue' | 'paid' | 'voided'
export type InvoicePaymentStatus = 'paid' | 'partial' | 'unpaid'

export type InitialSalePaymentInput = {
  amountMinor: number
  bankName?: string
  chequeDate?: string
  chequeNumber?: string
  idempotencyKey: string
  otherDescription?: string
  otherReference?: string
  paymentMethod: MoneyPaymentMethod
  reference?: string
  transactionReference?: string
  transferDate?: string
}

export type SaleSettlementInput = {
  accountIdempotencyKey: string
  excludeInvoiceVat?: boolean
  initialPayment?: InitialSalePaymentInput
  personId: string
}

export type InvoicePaymentSummary = {
  methods?: MoneyPaymentMethod[]
  bankPaymentPending?: boolean
  creditedMinor?: number
  fullyCredited?: boolean
  paidMinor: number
  personName?: string
  remainingMinor: number
  status: InvoicePaymentStatus
}

export type MoneyProductInput = {
  productId: string
  quantityMilliunits: number
  unitPriceMinor?: number
}

export type MoneyAccountInput = {
  title?: string
  openingCashAccount?: CashAccount
  direction: MoneyDirection
  dueDate?: string
  excludeInvoiceVat?: boolean
  idempotencyKey: string
  invoiceId?: string
  kind: MoneyKind
  note?: string
  originalAmountMinor?: number
  personId: string
  products?: MoneyProductInput[]
  recordDate: string
  reference?: string
  stockPurchaseId?: string
}

export type MoneyAccountUpdateInput = Omit<
  MoneyAccountInput,
  'direction' | 'idempotencyKey' | 'invoiceId' | 'stockPurchaseId'
>

export type MoneyPaymentInput = {
  affectsProfit?: boolean
  expectedEligibleMinor?: number
  registerMinor?: number
  countInMoneyOut?: boolean
  accountId: string
  amountMinor: number
  bankName?: string
  chequeDate?: string
  chequeNumber?: string
  createReceiptVoucher?: boolean
  idempotencyKey: string
  note?: string
  otherDescription?: string
  otherReference?: string
  paymentDate: string
  paymentMethod: MoneyPaymentMethod
  reference?: string
  transactionReference?: string
  transferDate?: string
}

export type MoneyPaymentAmountInput = {
  paymentId: string
  expectedAmountMinor: number
  amountMinor: number
}

export type MoneyEntryEdit = {
  affectsProfit?: boolean
  registerMinor?: number
  countInMoneyOut?: boolean
  kind: EditableMoneyRow['kind']
  accountId: string
  id: string
  expectedUpdatedAt: string
  amountMinor: number
  description: string
}

export type MoneyAdditionInput = {
  accountId: string
  amountMinor: number
  cashAccount?: CashAccount
  description: string
  entryDate: string
  idempotencyKey: string
}

export type SplitPaymentInput = Omit<MoneyPaymentInput, 'accountId'> & {
  personId: string
  direction: MoneyDirection
  allocations: { accountId: string; amountMinor: number }[]
}

export type MoneyCredit = { reductionMinor: number; carriedMinor: number; setAsideMinor: number }

export type MoneyRecordSummary = {
  hasStockPurchases?: boolean
  supplierTimeline?: {
    additions: import('./supplier-payments').SupplierAddition[]
    payments: import('./supplier-payments').SupplierPayment[]
  }
  credit?: MoneyCredit
  account: MoneyAccount
  totalAddedMinor: number
  derivedStatus: MoneyDerivedStatus
  paidMinor: number
  remainingMinor: number
}

export type MoneyAccountView = MoneyRecordSummary & {
  additions: MoneyAddition[]
  payments: MoneyPayment[]
}

export type MoneyLedgerRow = {
  id: string
  date: string
  balanceMinor: number
  voidReason?: string | null
} & (
  | { kind: 'opening'; amountMinor: number; amountLock?: 'document' | 'products' }
  | { kind: 'addition'; addition: MoneyAddition }
  | { kind: 'payment'; payment: MoneyPayment; amountLock?: 'credit' | 'expense' }
  | { kind: 'credit'; number: string; adjustmentMinor: number }
)

export type EditableMoneyRow = Exclude<MoneyLedgerRow, { kind: 'credit' }>

export type MoneyPersonBalance = {
  openRecords: number
  person: MoneyPerson
  remainingMinor: number
}

export type MoneySummary = {
  openRecords: number
  overdueMinor: number
  paidMinor: number
  remainingMinor: number
}

export type MoneyDashboard<T extends MoneyRecordSummary = MoneyAccountView> = {
  accounts: T[]
  market: MarketProfile
  people: MoneyPerson[]
  summary: MoneySummary
}

export type MoneyInvoiceOption = {
  customerName?: string
  id: string
  invoiceNumber: string
  issuedAt: string
  totalMinor: number
  vatMinor: number
}
