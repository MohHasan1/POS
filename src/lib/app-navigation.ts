import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Boxes,
  Building2,
  ChartNoAxesCombined,
  Columns3,
  ContactRound,
  FileText,
  History,
  Package,
  PackagePlus,
  PiggyBank,
  ReceiptCent,
  ReceiptText,
  Ruler,
  Tags,
  Settings,
  ShoppingCart,
  UsersRound,
  WalletCards,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'

import type { Dictionary } from './localization'
import { marketSupports, type MarketProfile } from './market'

export type NavigationItem = {
  href: string
  icon: LucideIcon
  label: string
}

export function getMoneyNavigation(dictionary: Dictionary): NavigationItem[] {
  return [
    { href: '/money/owed-to-us', icon: ArrowDownLeft, label: dictionary.owedToUs },
    { href: '/money/we-owe', icon: ArrowUpRight, label: dictionary.weOwe },
    { href: '/money/goals', icon: PiggyBank, label: dictionary.savingsGoals.title },
  ]
}

export function getAppNavigation(dictionary: Dictionary, market: MarketProfile) {
  const primary: NavigationItem[] = [
    { href: '/checkout', icon: ShoppingCart, label: dictionary.checkout },
    { href: '/service-board', icon: Columns3, label: dictionary.serviceBoard },
    { href: '/receipt-vouchers', icon: ReceiptText, label: dictionary.receiptVouchers },
  ]
  const money = getMoneyNavigation(dictionary)
  const inventory: NavigationItem[] = [
    { href: '/products', icon: Boxes, label: dictionary.products },
    { href: '/products/categories', icon: Tags, label: dictionary.productCategories.title },
    { href: '/products/stats', icon: ChartNoAxesCombined, label: dictionary.inventoryStats.title },
    { href: '/stock', icon: Warehouse, label: dictionary.stock.title },
    { href: '/stock/restock', icon: PackagePlus, label: dictionary.stock.restock },
    { href: '/stock/units', icon: Ruler, label: dictionary.stock.unitCatalog },
  ]
  const manage: NavigationItem[] = [
    { href: '/employees', icon: UsersRound, label: dictionary.employees },
    { href: '/people', icon: ContactRound, label: dictionary.people },
    { href: '/expenses', icon: ReceiptCent, label: dictionary.expenses },
    { href: '/payroll', icon: WalletCards, label: dictionary.payroll },
    { href: '/supplies', icon: Package, label: dictionary.supplyTracker.title },
    ...(marketSupports(market, 'historicalSales')
      ? [{ href: '/historical-sales', icon: History, label: dictionary.recordPastSale }]
      : []),
  ]
  const records: NavigationItem[] = [
    { href: '/invoices', icon: FileText, label: dictionary.invoices },
    { href: '/reports', icon: ChartNoAxesCombined, label: dictionary.reports },
    { href: '/reports/cash', icon: Banknote, label: dictionary.cashSummaryTitle },
  ]
  const settings: NavigationItem[] = [
    { href: '/business', icon: Building2, label: dictionary.businessInformation },
    { href: '/settings', icon: Settings, label: dictionary.settings },
  ]

  return { primary, money, inventory, manage, records, settings }
}
