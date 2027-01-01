import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { PaymentFundingFields, fundingDraft, registerAmount } from '@/components/cash/PaymentFundingFields'
import { Button } from '@/components/ui/button'
import { Accordion, AccordionItem, AccordionContent, AccordionTrigger } from '@/components/ui/accordion'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, formatMoney, minorToDecimal } from '@/lib/money'
import { maxStockCharges, stockChargeSchema, type StockChargeInput } from '@/lib/stock'

export type ChargeDraft = Omit<StockChargeInput, 'amountMinor' | 'method'> & { funding: string; amount: string; method: StockChargeInput['method'] | null }
const methods = ['cash', 'bank', 'unpaid'] as const

export function chargeDrafts(charges: StockChargeInput[], market: MarketProfile): ChargeDraft[] {
  return charges.map(({ amountMinor, ...row }) => ({ ...row, funding: fundingDraft(market, amountMinor, row.registerMinor, row.countInMoneyOut === false), amount: minorToDecimal(amountMinor, market) }))
}

export function parseCharges(charges: ChargeDraft[], market: MarketProfile) {
  return stockChargeSchema.array().max(maxStockCharges).safeParse(charges.map(({ amount, funding, ...row }) => ({
    ...row, amountMinor: decimalToMinor(amount, market), countInMoneyOut: funding === 'pending' ? false : undefined,
    registerMinor: row.method === 'unpaid' || funding === 'pending' ? undefined : registerAmount(funding, row.method, decimalToMinor(amount, market) ?? 0, market),
  })))
}

export function StockChargeFields({ charges, onChange, dictionary, market, today, productId }: {
  productId?: string
  charges: ChargeDraft[]
  onChange: (charges: ChargeDraft[]) => void
  dictionary: Dictionary
  market: MarketProfile
  today: string
}) {
  const copy = dictionary.purchaseDetails
  const visible = charges.filter((row) => row.productId === productId)
  const [open, setOpen] = useState<string[]>(() => visible.length ? ['charges'] : [])
  const total = visible.reduce((sum, row) => sum + (decimalToMinor(row.amount, market) ?? 0), 0)
  const labels = { cash: dictionary.payment_cash, bank: dictionary.payment_bank_transfer, unpaid: dictionary.unpaid }
  function update(id: string, patch: Partial<ChargeDraft>) {
    onChange(charges.map((row) => row.id === id ? { ...row, ...patch } : row))
  }
  return (
    <Accordion value={open} onValueChange={setOpen} className={productId ? 'rounded-lg bg-card' : 'rounded-xl bg-card shadow-sm'}>
      <AccordionItem value="charges">
        <AccordionTrigger>
          <span>{productId ? copy.productCharges : copy.globalCharges} {visible.length > 0 && <strong className="ml-1 tabular-nums">{formatMoney(total, market)}</strong>}</span>
        </AccordionTrigger>
        <AccordionContent className="space-y-3 px-4 pb-4 pt-1">
          <p className="text-sm text-muted-foreground">{productId ? copy.productChargeHelp : copy.chargeHelp}</p>
          {visible.map((row) => (
            <div key={row.id} className="space-y-3 rounded-lg bg-muted/30 p-3">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 sm:grid-cols-[2fr_1fr_auto]">
                <Label className="grid gap-1.5">{copy.chargeName}
                  <Input placeholder={copy.chargeExample} maxLength={160} value={row.description}
                    onChange={(event) => update(row.id, { description: event.target.value })} />
                </Label>
                <Label className="grid gap-1.5 max-sm:col-span-2">{copy.chargeAmount}
                  <Input inputMode="decimal" value={row.amount} onChange={(event) => update(row.id, { amount: event.target.value })} />
                </Label>
                <Button variant="destructive-subtle" size="icon" type="button" className="max-sm:col-start-2 max-sm:row-start-1"
                  aria-label={dictionary.remove} onClick={() => onChange(charges.filter(({ id }) => row.id !== id))}>
                  <Trash2 aria-hidden="true" />
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor={row.id}>{dictionary.paymentStatus} <span className="text-destructive">*</span></Label>
                  <Select required value={row.method} onValueChange={(method) => {
                    if (method) update(row.id, { method, paidOn: method === 'unpaid' ? undefined : row.paidOn ?? today })
                  }}>
                    <SelectTrigger id={row.id} className="w-full"><SelectValue>{row.method ? labels[row.method] : dictionary.stock.selectPayment}</SelectValue></SelectTrigger>
                    <SelectContent>{methods.map((method) => <SelectItem key={method} value={method}>{labels[method]}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                {row.method && row.method !== 'unpaid' && <>
                  <Label className="grid gap-1.5">{copy.paidOn}
                    <Input type="date" max={today} value={row.paidOn ?? ''} onChange={(event) => update(row.id, { paidOn: event.target.value })} />
                  </Label>
                  <PaymentFundingFields dictionary={dictionary} market={market} method={row.method}
                    total={decimalToMinor(row.amount, market) ?? 0} draft={row.funding}
                    onChange={(funding) => update(row.id, { funding })} />
                </>}
              </div>
            </div>
          ))}
          <Button variant="add" type="button" disabled={charges.length >= maxStockCharges} onClick={() => onChange([
            ...charges, { id: crypto.randomUUID(), productId, amount: '', description: '', method: null, funding: 'register' },
          ])}>
            <Plus aria-hidden="true" />{copy.addCharge}
          </Button>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  )
}
