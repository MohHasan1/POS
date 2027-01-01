import { useId } from 'react'

import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, formatMoney, minorToDecimal } from '@/lib/money'

export function fundingDraft(market: MarketProfile, total: number, registerMinor?: number | null, excluded?: boolean | null) {
  if (excluded) return 'pending'
  if (registerMinor === 0) return 'outside'
  if (registerMinor == null || registerMinor === total) return 'register'
  return minorToDecimal(registerMinor, market)
}

export function registerAmount(draft: string, method: string | null, total: number, market: MarketProfile) {
  if (method !== 'cash' || draft === 'outside' || draft === 'pending') return 0
  if (draft === 'register') return total
  const amount = decimalToMinor(draft, market)
  return amount != null && amount >= 0 && amount <= total ? amount : null
}

export function PaymentFundingFields({ dictionary, market, method, total, draft, onChange, disabled }: {
  dictionary: Dictionary
  market: MarketProfile
  method: string | null
  total: number
  draft: string
  onChange: (draft: string) => void
  disabled?: boolean
}) {
  const id = useId()
  const copy = dictionary.funding
  const cash = method === 'cash'
  const split = draft !== 'register' && draft !== 'outside' && draft !== 'pending'
  const register = registerAmount(draft, method, total, market)
  const bank = method === 'bank' || method === 'bank_transfer'
  const money = (amount: number) => formatMoney(amount, market)
  if (draft === 'pending') {
    return <p className="text-sm text-muted-foreground sm:col-span-2">{copy.pendingAmount} · {copy.pendingHint}</p>
  }
  return (
    <div className="space-y-3 rounded-lg bg-muted/50 p-3 sm:col-span-2">
      <div className="flex flex-wrap gap-x-5 gap-y-3">
        <Label className="flex items-center gap-2">
          <Checkbox checked={cash && draft !== 'outside'} disabled={disabled || !cash}
            onCheckedChange={(value) => onChange(value ? 'register' : 'outside')} />
          {copy.register}
        </Label>
        {cash && draft !== 'outside' && <Label className="flex items-center gap-2">
          <Checkbox checked={split} disabled={disabled} onCheckedChange={(value) => onChange(value ? '' : 'register')} />
          {copy.split}
        </Label>}
      </div>
      {cash && split && <div className="space-y-1.5">
        <Label htmlFor={id}>{copy.registerAmount}</Label>
        <Input id={id} inputMode="decimal" required disabled={disabled} value={draft}
          aria-invalid={register === null} onChange={(event) => onChange(event.target.value)} />
        {register === null && draft && <p className="text-sm text-destructive" role="alert">{copy.invalidSplit}</p>}
      </div>}
      <div className="flex flex-wrap justify-between gap-2 text-sm tabular-nums" aria-live="polite">
        <span>{copy.registerAmount} <strong>{register == null ? '—' : money(register)}</strong></span>
        <span>{bank ? copy.bank : copy.otherFunds} <strong>{register == null ? '—' : money(total - register)}</strong></span>
      </div>
    </div>
  )
}
