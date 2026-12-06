'use client'

import { useEffect, useId, useState, useTransition, type FormEvent } from 'react'

import { getCashMovementBalancesAction, recordCashMovementAction } from '@/actions/cash'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cashMovementDeltas, cashMovementExceedsBalance, cashMovementSchema, type CashAccount, type CashBalances, type CashMovementInput } from '@/lib/cash'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { signedDecimalToMinor } from '@/lib/money'

import { CashMovementBalanceCard, CashMovementFields, type MovementAmounts } from './CashMovementFields'

type MovementKind = CashMovementInput['kind']
const emptyAmounts: MovementAmounts = { cash: '', bank: '', amount: '' }

export function CashMovementDialog({ canReconcile, dictionary, market, money, today, onClose, onSaved }: {
  canReconcile: boolean
  dictionary: Dictionary
  market: MarketProfile
  money: (minor: number) => string
  today: string
  onClose: () => void
  onSaved: () => void
}) {
  const copy = dictionary.cashSummary
  const id = useId()
  const [requestId] = useState(() => crypto.randomUUID())
  const [kind, setKind] = useState<MovementKind>('income')
  const [transferFrom, setTransferFrom] = useState<CashAccount>('cash')
  const [date, setDate] = useState(today)
  const [amounts, setAmounts] = useState(emptyAmounts)
  const [loadedBalance, setLoadedBalance] = useState<{ date: string; balances: CashBalances | null }>()
  const [error, setError] = useState('')
  const [loading, startTransition] = useTransition()
  const reconciles = kind === 'reconcile'
  const balanceDate = reconciles ? today : date
  const balances = loadedBalance?.date === balanceDate ? loadedBalance.balances : undefined
  const options: { value: MovementKind; label: string }[] = (['income', 'outflow', 'transfer', 'reconcile'] as const)
    .filter((value) => value !== 'reconcile' || canReconcile)
    .map((value) => ({ value, label: copy[value] }))
  const accounts = [
    { value: 'cash', label: copy.hand, balanceKey: 'cashMinor' },
    { value: 'bank', label: dictionary.payrollBank, balanceKey: 'bankMinor' },
  ] as const

  useEffect(() => {
    let active = true
    void getCashMovementBalancesAction(balanceDate).then(
      (result) => { if (active) setLoadedBalance({ date: balanceDate, balances: result.ok ? result.data ?? null : null }) },
      () => { if (active) setLoadedBalance({ date: balanceDate, balances: null }) },
    )
    return () => { active = false }
  }, [balanceDate])

  function parseMovement(note = '') {
    const amount = (name: keyof MovementAmounts) => {
      const value = amounts[name].trim()
      return value ? signedDecimalToMinor(value, market) : undefined
    }
    const entered = kind === 'transfer'
      ? { account: transferFrom, amountMinor: amount('amount') }
      : { cashMinor: amount('cash'), bankMinor: amount('bank') }
    return cashMovementSchema.safeParse({ id: requestId, kind, ...entered, date: balanceDate, note })
  }

  const draft = parseMovement()
  const changes = balances && draft.success ? cashMovementDeltas(draft.data, balances) : null
  const overBalance = balances && changes && (kind === 'outflow' || kind === 'transfer') && cashMovementExceedsBalance(changes, balances)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const note = String(new FormData(event.currentTarget).get('note') ?? '')
    const movement = parseMovement(note)
    if (!movement.success) { setError(copy.amountError); return }
    setError('')
    startTransition(async () => {
      const result = await recordCashMovementAction(movement.data)
      if (!result.ok) setError(result.error)
      else onSaved()
    })
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !loading) onClose() }}>
      <DialogContent showCloseButton={false} className="max-h-[92dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{copy.movement}</DialogTitle>
          <DialogDescription>{copy.movementDescription}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" aria-busy={loading}>
          <div className="space-y-2" aria-live="polite">
            <p className="text-sm font-medium">
              {copy.movementBalances}
            </p>
            {balances ? (
              <CashMovementBalanceCard accounts={accounts} balances={balances} money={money} />
            ) : <p className="text-sm text-muted-foreground">{balances === undefined ? dictionary.loading : copy.movementBalancesUnavailable}</p>}
          </div>
          <fieldset disabled={loading} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={id + 'kind'}>{copy.kind}</Label>
              <Select items={options} value={kind} onValueChange={(value) => {
                if (value && value !== kind) { setKind(value); setAmounts(emptyAmounts) }
              }}>
                <SelectTrigger id={id + 'kind'} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{options.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <CashMovementFields accounts={accounts} balances={balances} dictionary={dictionary} id={id}
              kind={kind} market={market} transferFrom={transferFrom} amounts={amounts}
              onAmountChange={(field, value) => setAmounts((current) => ({ ...current, [field]: value }))}
              onTransferFromChange={(account) => {
                if (account !== transferFrom) { setTransferFrom(account); setAmounts(emptyAmounts) }
              }} />
            {!reconciles && (
              <div className="space-y-1.5">
                <Label htmlFor={id + 'date'}>{dictionary.date}</Label>
                <Input id={id + 'date'} name="date" type="date" value={date} max={today} required
                  onChange={(event) => setDate(event.target.value)} />
              </div>
            )}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={id + 'note'}>{reconciles ? dictionary.reason : dictionary.note}</Label>
              <Textarea name="note" id={id + 'note'} maxLength={500} rows={2} required={reconciles} />
            </div>
          </fieldset>
          <div aria-live="polite">
            {balances && changes && (
              <div className="space-y-2">
                <p className="text-sm font-medium">{copy.movementAfterSaving}</p>
                <CashMovementBalanceCard accounts={accounts} money={money} changes={changes} balances={{
                  cashMinor: balances.cashMinor + changes.cashMinor,
                  bankMinor: balances.bankMinor + changes.bankMinor,
                }} />
                {overBalance && <p className="text-sm text-destructive">{copy.movementExceedsBalance}</p>}
              </div>
            )}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="cancel" disabled={loading} onClick={onClose}>{dictionary.cancel}</Button>
            <Button type="submit" variant="success" disabled={loading}>{loading ? dictionary.saving : dictionary.save}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
