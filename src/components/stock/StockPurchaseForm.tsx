'use client'

import Link from 'next/link'
import { unstable_rethrow, useRouter } from 'next/navigation'
import { useState, useTransition, type SubmitEvent } from 'react'

import { postStockPurchaseAction } from '@/actions/stock'
import { Button, buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { CashAccount } from '@/lib/cash'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, formatMoney, minorToDecimal } from '@/lib/money'
import { purchaseAmounts, stockUnitIdentity, stockUnits, suggestedPurchaseQuantity } from '@/lib/stock'
import type { MoneyPerson, Product } from '@/payload-types'

import { StockPurchaseLine, type PurchaseDraft } from './StockPurchaseLine'
import { StockPurchasePayment, type PurchasePaymentMode } from './StockPurchasePayment'
import { StockPurchasePicker, type PurchaseChoice } from './StockPurchasePicker'

function parseRow(row: PurchaseDraft, market: MarketProfile) {
  const quantity = Number(row.quantity)
  const unitPriceMinor = decimalToMinor(row.price, market)
  const excludedVatMinor = market.taxMode === 'saudiVat' && row.vat.trim() ? decimalToMinor(row.vat, market) : 0
  if (!Number.isInteger(quantity) || quantity < 1 || unitPriceMinor === null || excludedVatMinor === null) return null
  try {
    return {
      productId: row.product.id, unitKey: row.unit.key, quantity, unitPriceMinor, excludedVatMinor,
      ...purchaseAmounts(quantity, unitPriceMinor, excludedVatMinor),
    }
  } catch {
    return null
  }
}

type QuickRestockOptions = {
  preferredUnitKey?: string
  requestedPieces: number
  onCancel: () => void
  onSaved: () => void
  onSavingChange: (saving: boolean) => void
}

export function StockPurchaseForm({ dictionary, market, people, prices, products, initialProductId, today, quickRestock }: {
  dictionary: Dictionary; market: MarketProfile; people: MoneyPerson[]; prices: Record<string, number>
  products: Product[]; initialProductId?: string; today: string; quickRestock?: QuickRestockOptions
}) {
  const router = useRouter()
  const copy = dictionary.stock
  const choices = products.flatMap((product) => stockUnits(product).filter(({ buy }) => buy)
    .map((unit) => ({ key: stockUnitIdentity(product.id, unit.key), product, unit })))
  const [rows, setRows] = useState<PurchaseDraft[]>(() => {
    const productChoices = choices.filter(({ product }) => product.id === initialProductId)
    const choice = productChoices.find(({ unit }) => unit.key === quickRestock?.preferredUnitKey) ?? productChoices[0]
    if (!choice) return []
    const quantity = quickRestock
      ? suggestedPurchaseQuantity(quickRestock.requestedPieces - (choice.product.stockOnHand ?? 0), choice.unit.pieces)
      : 1
    return [draft(choice, String(quantity))]
  })
  const [id] = useState(() => crypto.randomUUID())
  const [mode, setMode] = useState<PurchasePaymentMode | null>(null)
  const [supplierId, setSupplierId] = useState('')
  const [account, setAccount] = useState<CashAccount>('cash')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const parsedRows = rows.map((row) => parseRow(row, market))
  const total = parsedRows.reduce((value, row) => value + (row?.totalMinor ?? 0), 0)
  const cost = parsedRows.reduce((value, row) => value + (row?.costMinor ?? 0), 0)
  const money = (minor: number) => formatMoney(minor, market, market.locale)

  function draft(choice: PurchaseChoice, quantity = '1'): PurchaseDraft {
    const price = prices[choice.key]
    return { ...choice, quantity, price: price === undefined ? '' : minorToDecimal(price, market), vat: '' }
  }

  function add(choice: PurchaseChoice) {
    setRows((previous) => previous.some(({ key }) => key === choice.key)
      ? previous.map((row) => row.key === choice.key ? { ...row, quantity: String((Number(row.quantity) || 0) + 1) } : row)
      : [...previous, draft(choice)])
  }

  function update(key: string, patch: Partial<Pick<PurchaseDraft, 'quantity' | 'price' | 'vat'>>) {
    setRows((previous) => previous.map((row) => row.key === key ? { ...row, ...patch } : row))
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const items = parsedRows.filter((row) => row !== null)
    if (!items.length || items.length !== rows.length) { setError(copy.invalidRows); return }
    if (!mode) { setError(copy.selectPayment); return }
    if (mode !== 'paid' && !supplierId) { setError(dictionary.selectPersonRequired); return }
    const fields = new FormData(event.currentTarget)
    const text = (field: string) => String(fields.get(field) ?? '').trim() || undefined
    const paidMinor = mode === 'partial' ? decimalToMinor(text('paid') ?? '', market) : undefined
    if (paidMinor === null) { setError(copy.invalidRows); return }
    setError('')
    quickRestock?.onSavingChange(true)
    startTransition(async () => {
      try {
        const result = await postStockPurchaseAction({
          id, items, paymentMode: mode, paidMinor, paymentAccount: mode === 'later' ? undefined : account,
          supplierId: supplierId || undefined, supplierDate: quickRestock ? today : text('supplierDate'), dueDate: text('dueDate'),
          reference: text('reference'), note: text('note'), bankName: text('bankName'),
          transactionReference: text('transactionReference'),
        })
        if (!result.ok) { setError(result.error); return }
        if (quickRestock) quickRestock.onSaved()
        else router.push(`/stock/purchases/${result.data.id}`)
        router.refresh()
      } catch (error) {
        unstable_rethrow(error)
        setError(dictionary.genericError)
      } finally {
        quickRestock?.onSavingChange(false)
      }
    })
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <section className="space-y-3 rounded-xl bg-card p-4 shadow-sm">
        {!quickRestock && <StockPurchasePicker dictionary={dictionary} choices={choices} onAdd={add} />}
        {!rows.length && <p className="text-sm text-muted-foreground">{copy.restockHint}</p>}
        {rows.map((row, index) => (
          <StockPurchaseLine key={row.key} dictionary={dictionary} market={market} row={row}
            total={parsedRows[index]?.totalMinor}
            units={choices.filter((choice) => choice.product.id === row.product.id &&
              (choice.key === row.key || !rows.some(({ key }) => key === choice.key)))}
            onChange={(patch) => update(row.key, patch)}
            onRemove={quickRestock ? undefined : () => setRows((current) => current.filter(({ key }) => key !== row.key))}
            onUnitChange={(choice) => setRows((current) => current.map((entry) =>
              entry.key === row.key ? draft(choice, row.quantity) : entry))} />
        ))}
        <div className="flex flex-wrap gap-5 rounded-lg bg-primary/10 p-3 text-sm">
          <span>{dictionary.total} <strong className="ml-1 tabular-nums">{money(total)}</strong></span>
          {market.taxMode === 'saudiVat' && <span>{copy.shopCost} <strong className="ml-1 tabular-nums">{money(cost)}</strong></span>}
        </div>
      </section>
      <StockPurchasePayment account={account} dictionary={dictionary} mode={mode} onAccountChange={setAccount}
        onModeChange={setMode} people={people} supplierId={supplierId} onSupplierChange={setSupplierId} today={today} total={total} />
      {!quickRestock && <section className="grid gap-3 rounded-xl bg-card p-4 shadow-sm sm:grid-cols-2">
        <Label className="grid gap-1.5">{copy.supplierDate}<Input name="supplierDate" type="date" defaultValue={today} max={today} /></Label>
        <Label className="grid gap-1.5">{copy.supplierReference}<Input name="reference" maxLength={120} /></Label>
        <Label className="grid gap-1.5 sm:col-span-2">{dictionary.note}<Textarea name="note" maxLength={500} /></Label>
      </section>}
      <div className="space-y-2">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <p className="text-sm text-muted-foreground">{copy.postedHint}</p>
        <div className="flex gap-2">
          {quickRestock
            ? <Button type="button" variant="cancel" onClick={quickRestock.onCancel} disabled={pending}>{dictionary.cancel}</Button>
            : <Link href="/stock/purchases" className={buttonVariants({ variant: 'cancel' })}>{dictionary.cancel}</Link>}
          <Button variant="success" type="submit" disabled={pending || !rows.length}>{pending ? dictionary.saving : dictionary.save}</Button>
        </div>
      </div>
    </form>
  )
}
