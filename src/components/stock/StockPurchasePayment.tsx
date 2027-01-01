'use client'

import { useState } from 'react'
import { decimalToMinor } from '@/lib/money'
import { PaymentFundingFields } from '@/components/cash/PaymentFundingFields'
import { SupplierRecordPicker } from './SupplierRecordPicker'
import type { MarketProfile } from '@/lib/market'
import { CashAccountSelector } from '@/components/cash/CashAccountSelector'
import { MoneyPersonSelector } from '@/components/money/MoneyPersonSelector'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { CashAccount } from '@/lib/cash'
import type { Dictionary } from '@/lib/localization'
import type { MoneyPerson } from '@/payload-types'

const paymentModes = [{ key: 'paid', label: 'paidFull' }, { key: 'partial', label: 'partiallyPaid' }, { key: 'later', label: 'payLater' }] as const
export type PurchasePaymentMode = (typeof paymentModes)[number]['key']

export function StockPurchasePayment({ account, dictionary, mode, onAccountChange, onModeChange, people, supplierId, onSupplierChange, total, today, defaults, market, recordId, onRecordChange, funding, onFundingChange, editing, direct, directAccount }: {
  account: CashAccount | null; dictionary: Dictionary; mode: PurchasePaymentMode | null; onAccountChange: (value: CashAccount) => void
  onModeChange: (value: PurchasePaymentMode | null) => void; people: MoneyPerson[]; supplierId: string
  onSupplierChange: (id: string) => void; total: number; today: string
  market: MarketProfile
  recordId: string
  onRecordChange: (id: string) => void
  funding: string
  onFundingChange: (value: string) => void
  directAccount?: CashAccount | null
  editing?: boolean
  direct?: boolean
  defaults?: { paid?: string; dueDate?: string; bankName?: string; transactionReference?: string }
}) {
  const [paid, setPaid] = useState(defaults?.paid ?? '')
  const copy = dictionary.stock
  const due = mode === 'partial' || mode === 'later'
  const paying = (mode === 'paid' && total > 0) || mode === 'partial'
  return (
    <section className="grid gap-4 rounded-xl bg-card p-4 shadow-sm sm:grid-cols-2">
      {!editing && <div className="space-y-1.5">
        <Label htmlFor="purchase-payment-status">{dictionary.paymentStatus} <span className="text-destructive">*</span></Label>
        <Select required value={mode} onValueChange={onModeChange}>
          <SelectTrigger id="purchase-payment-status" className="w-full">
            <SelectValue>{mode ? copy[paymentModes.find(({ key }) => key === mode)!.label] : copy.selectPayment}</SelectValue>
          </SelectTrigger>
          <SelectContent>{paymentModes.map(({ key, label }) => <SelectItem key={key} value={key}>{copy[label]}</SelectItem>)}</SelectContent>
        </Select>
      </div>}
      <div className="sm:col-span-2">
        <MoneyPersonSelector dictionary={dictionary} idPrefix="purchase-supplier" label={copy.supplier}
          people={people} value={supplierId} optional={!due && (!editing || direct)} onClear={!due && (!editing || direct) ? () => onSupplierChange('') : undefined}
          onValueChange={(person) => onSupplierChange(person.id)} />
      </div>
      {supplierId && !direct && total > 0 && <SupplierRecordPicker key={supplierId} personId={supplierId}
        recordId={recordId} onChange={onRecordChange} dictionary={dictionary} market={market} />}
      {editing && !direct && <p className="text-sm text-muted-foreground sm:col-span-2">{dictionary.purchaseDetails.editRecordHelp}</p>}
      {editing && direct && <PaymentFundingFields dictionary={dictionary} market={market} method={directAccount ?? null}
        total={total} draft={funding} onChange={onFundingChange} />}
      {mode === 'partial' && <Label className="grid gap-1.5">{copy.paidNow}<Input name="paid" inputMode="decimal" value={paid} onChange={(event) => setPaid(event.target.value)} required /></Label>}
      {due && !recordId && <Label className="grid gap-1.5">{dictionary.dueDateOptional}<Input name="dueDate" type="date" min={today} defaultValue={defaults?.dueDate} /></Label>}
      {paying && (
        <div className="space-y-3 sm:col-span-2">
          <CashAccountSelector required dictionary={dictionary} value={account} onChange={onAccountChange} />
          {account && <PaymentFundingFields dictionary={dictionary} market={market} method={account}
            total={mode === 'partial' ? decimalToMinor(paid, market) ?? 0 : total} draft={funding} onChange={onFundingChange} />}
          {account === 'bank' && supplierId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Label className="grid gap-1.5">{dictionary.bankName}<Input name="bankName" maxLength={120} defaultValue={defaults?.bankName} required /></Label>
              <Label className="grid gap-1.5">{dictionary.transactionReference}<Input name="transactionReference" maxLength={120} defaultValue={defaults?.transactionReference} required /></Label>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
