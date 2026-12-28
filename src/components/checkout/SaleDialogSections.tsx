import type { ReactNode } from 'react'

import { SaleCustomerSelector, SaleSettlementPanel, type SaleSettlementProps } from '@/components/money/SaleSettlementPanel'
import type { Dictionary } from '@/lib/localization'

export function SaleTotal({ label, amount }: { label: string; amount: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-primary/10 px-4 py-3">
      <span className="font-medium">{label}</span>
      <strong className="text-lg tabular-nums">{amount}</strong>
    </div>
  )
}

function SaleSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3 rounded-lg bg-muted/50 p-3 sm:p-4">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </section>
  )
}

export function SaleDialogSections({ dictionary, details, staff, customer, payment, settlement }: {
  dictionary: Dictionary
  details: ReactNode
  staff: ReactNode
  customer?: ReactNode
  payment: ReactNode
  settlement?: Omit<SaleSettlementProps, 'dictionary'>
}) {
  return (
    <div className="grid min-w-0 gap-3">
      <SaleSection title={dictionary.saleDetails}>{details}</SaleSection>
      <SaleSection title={dictionary.customerAndStaff}>
        {staff}
        {settlement && <SaleCustomerSelector dictionary={dictionary} {...settlement} />}
        {customer}
      </SaleSection>
      <SaleSection title={dictionary.salePayment}>
        {payment}
        {settlement && <SaleSettlementPanel dictionary={dictionary} {...settlement} />}
      </SaleSection>
    </div>
  )
}
