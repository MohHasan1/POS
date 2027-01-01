'use client'

import { fundingDraft, registerAmount } from '@/components/cash/PaymentFundingFields'
import { notifySuccess } from '@/components/ui/sonner'
import Link from 'next/link'
import { unstable_rethrow, useRouter } from 'next/navigation'
import { useMemo, useState, useTransition, type SubmitEvent } from 'react'

import { addExistingStockAction, postStockPurchaseAction, correctStockPurchaseAction, previewPurchaseCorrectionAction } from '@/actions/stock'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { CashAccount } from '@/lib/cash'
import type { CartStockSuggestion } from '@/lib/cart-stock'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { decimalToMinor, formatMoney, minorToDecimal } from '@/lib/money'
import type { ProductBuyingEstimates } from '@/lib/product-pricing'
import { parseStockCostRate } from '@/lib/stock-cost-rate'
import { resolveCountPrice } from '@/lib/stock-count-cost'
import type { ProductSummary } from '@/lib/pos-types'
import {
  checkoutPurchaseSchema, existingStockBatchSchema, maxStockAmount, purchaseAmounts, stockUnitIdentity, stockUnits, suggestedPurchaseQuantity,
  type CheckoutPurchaseInput,
} from '@/lib/stock'
import { allocateStockCharges } from '@/lib/stock-charges'
import { moneyRelationId } from '@/lib/money-accounts'
import { toMarketDateInput } from '@/lib/calendar'
import type { StockChargeInput, PurchaseCorrectionInput } from '@/lib/stock'
import type { PurchasePreview } from '@/services/purchase-corrections'
import type { MoneyPerson, StockPurchase } from '@/payload-types'

import { PurchaseCorrectionReview } from './PurchaseCorrectionReview'
import { chargeDrafts, parseCharges, StockChargeFields } from './StockChargeFields'
import { StockPurchaseLine, type PurchaseDraft } from './StockPurchaseLine'
import { StockPurchasePayment, type PurchasePaymentMode } from './StockPurchasePayment'
import { StockPurchasePicker, type PurchaseChoice, type PurchaseProduct } from './StockPurchasePicker'

function parseRow(row: PurchaseDraft, market: MarketProfile, exactTotal: boolean) {
  const quantity = Number(row.quantity)
  const priceMinor = decimalToMinor(row.price, market)
  const excludedVatMinor = market.taxMode === 'saudiVat' && row.vat.trim() ? decimalToMinor(row.vat, market) : 0
  if (!Number.isInteger(quantity) || quantity < 1 || priceMinor === null || excludedVatMinor === null) return null
  try {
    return {
      line: { productId: row.product.id, unitKey: row.unit.key, quantity, excludedVatMinor },
      priceMinor,
      ...purchaseAmounts(quantity, priceMinor, excludedVatMinor, exactTotal ? priceMinor : undefined),
    }
  } catch {
    return null
  }
}

type QuickRestockOptions = {
  estimates: ProductBuyingEstimates
  suggestions: CartStockSuggestion[]
  cart: boolean
  onCancel: () => void
  onSaved: (productIds: string[]) => void
  onSavingChange: (saving: boolean) => void
}

type CheckoutPurchaseOptions = {
  saved: CheckoutPurchaseInput | null
  requestedPieces: ReadonlyMap<string, number>
  suggestions: CartStockSuggestion[]
  onCancel: () => void
  onSave: (purchase: CheckoutPurchaseInput) => void
}

type EditPurchase = { record: StockPurchase; accountId?: string; charges: StockChargeInput[] }

export function StockPurchaseForm({ dictionary, market, people, prices, products, initialProductId, today, quickRestock, checkout, edit }: {
  edit?: EditPurchase
  dictionary: Dictionary; market: MarketProfile; people: MoneyPerson[]; prices: Record<string, number>
  products: ProductSummary[]; initialProductId?: string; today: string; quickRestock?: QuickRestockOptions
  checkout?: CheckoutPurchaseOptions
}) {
  const router = useRouter()
  const copy = dictionary.stock
  const exactTotal = !!checkout || !!edit?.record.checkoutInvoice
  const purchaseProducts = useMemo(() => products.flatMap((product) => {
    const choices = stockUnits(product).filter(({ buy }) => buy)
      .map((unit) => ({ key: stockUnitIdentity(product.id, unit.key), product, unit }))
    return choices.length ? [{ product, choices }] : []
  }), [products])
  const choices = purchaseProducts.flatMap((product) => product.choices)
  const existing = edit?.record
  const activeChoices = choices.filter(({ product }) => product.active)
  const availableProducts = useMemo(() => purchaseProducts.filter(({ product }) => product.active), [purchaseProducts])
  const saved = checkout?.saved
  const suggestions = checkout?.suggestions ?? quickRestock?.suggestions
  const [id] = useState(() => saved?.id ?? crypto.randomUUID())
  const [stockIds] = useState(() => new Map(quickRestock?.suggestions.map(({ productId }) =>
    [productId, crypto.randomUUID()])))
  function draft(choice: PurchaseChoice, quantity?: string): PurchaseDraft {
    const price = exactTotal ? undefined : prices[choice.key]
    const suggested = suggestions?.find(({ productId, unitKey }) => productId === choice.product.id && unitKey === choice.unit.key)
    const count = suggested?.quantity ?? (checkout
      ? suggestedPurchaseQuantity(checkout.requestedPieces.get(choice.product.id) ?? 0, choice.unit.pieces) : 1)
    return { ...choice, selected: true, manualCost: '', quantity: quantity ?? String(count),
      price: price === undefined ? '' : minorToDecimal(price, market), vat: '' }
  }

  const [rows, setRows] = useState<PurchaseDraft[]>(() => {
    if (existing) return existing.items.map((item) => {
      const product = products.find(({ id }) => id === moneyRelationId(item.product))!
      const key = stockUnitIdentity(product.id, item.unitKey)
      const matching = choices.find((choice) => choice.key === key)
      const unit = matching?.unit ?? {
        ...stockUnits(product)[0], key: item.unitKey, name: item.unitName, pieces: item.piecesPerUnit, buy: false,
      }
      return { product, key, unit, itemId: item.id ?? undefined, selected: true, manualCost: '', quantity: String(item.quantity),
        price: minorToDecimal(exactTotal ? item.lineTotalMinor ?? item.unitPriceMinor * item.quantity : item.unitPriceMinor, market),
        vat: item.excludedVatMinor ? minorToDecimal(item.excludedVatMinor, market) : '' }
    })
    if (saved) return saved.items.flatMap((item) => {
      const choice = choices.find(({ key }) => key === stockUnitIdentity(item.productId, item.unitKey))
      return choice ? [{ ...choice, selected: true, manualCost: '', quantity: String(item.quantity), price: minorToDecimal(item.lineTotalMinor, market),
        vat: item.excludedVatMinor ? minorToDecimal(item.excludedVatMinor, market) : '' }] : []
    })
    if (suggestions) return suggestions.flatMap(({ productId, unitKey, quantity }) => {
      const choice = choices.find(({ key }) => key === stockUnitIdentity(productId, unitKey))
      if (!choice) return []
      return [{ ...draft(choice, String(Math.max(1, quantity))), selected: quantity > 0 }]
    })
    const choice = choices.find(({ product }) => product.id === initialProductId)
    return choice ? [draft(choice)] : []
  })
  const [mode, setMode] = useState<PurchasePaymentMode | null>(saved?.paymentMode ?? null)
  const [supplierId, setSupplierId] = useState(saved?.supplierId ?? moneyRelationId(existing?.supplier) ?? '')
  const [recordId, setRecordId] = useState(saved?.supplierRecordId ?? edit?.accountId ?? '')
  const [funding, setFunding] = useState(() => fundingDraft(market, saved?.paidMinor ?? existing?.totalMinor ?? 0,
    saved?.registerMinor ?? existing?.registerMinor, saved?.countInMoneyOut === false || existing?.excludeFromCash))
  const [charges, setCharges] = useState(() => chargeDrafts(saved?.charges ?? edit?.charges ?? [], market))
  const [review, setReview] = useState<{ input: PurchaseCorrectionInput; preview: PurchasePreview } | null>(null)
  const [account, setAccount] = useState<CashAccount | null>(saved?.paymentAccount ?? null)
  const [recordPurchase, setRecordPurchase] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  function changeCharges(next: typeof charges) {
    setCharges(next)
    setError('')
  }
  const stockOnly = Boolean(quickRestock) && !recordPurchase
  const PurchaseActions = checkout || quickRestock ? DialogFooter : 'div'
  const selectedRows = rows.filter(({ selected }) => selected)
  const parsedRows = stockOnly ? [] : selectedRows.map((row) => parseRow(row, market, exactTotal))
  const total = parsedRows.reduce((value, row) => value + (row?.totalMinor ?? 0), 0)
  const cost = parsedRows.reduce((value, row) => value + (row?.costMinor ?? 0), 0)
  const parsedCharges = parseCharges(charges, market)
  const chargeAmounts = charges.map((row) => ({ productId: row.productId, amountMinor: decimalToMinor(row.amount, market) ?? 0 }))
  const feeTotal = chargeAmounts.reduce((sum, row) => sum + row.amountMinor, 0)
  const productsWithCharges = new Set(charges.map(({ productId }) => productId))
  const firstUnit = new Map<string, string>()
  for (const row of selectedRows) {
    if (!firstUnit.has(row.product.id)) firstUnit.set(row.product.id, row.key)
  }
  const shares = parsedRows.length > 0 && parsedRows.every(Boolean) && feeTotal <= maxStockAmount
    ? allocateStockCharges(parsedRows.flatMap((row, index) => row ? [{
      ...row.line, piecesPerUnit: selectedRows[index].unit.pieces,
    }] : []), chargeAmounts) : []
  const lineAmounts = new Map(selectedRows.map(({ key }, index) => [key, {
    total: parsedRows[index]?.totalMinor, charge: shares[index],
  }]))
  const money = (minor: number) => formatMoney(minor, market, market.locale)

  function add(choice: PurchaseChoice) {
    if (checkout && rows.some(({ key }) => key === choice.key)) {
      document.getElementById(`restock-quantity-${choice.key}`)?.focus()
      return
    }
    setRows((previous) => previous.some(({ key }) => key === choice.key)
      ? previous.map((row) => row.key === choice.key ? { ...row, quantity: String((Number(row.quantity) || 0) + 1) } : row)
      : [...previous, draft(choice)])
  }

  function selectProduct(option: PurchaseProduct) {
    const available = option.choices.filter((choice) => !rows.some(({ key }) => key === choice.key))
    const preferred = suggestions?.find(({ productId }) => productId === option.product.id)?.unitKey
    const unused = available.find(({ unit }) => unit.key === preferred) ?? available[0]
    if (unused) {
      add(unused)
      return
    }
    const first = rows.find(({ product }) => product.id === option.product.id)
    if (first) document.getElementById(`restock-quantity-${first.key}`)?.focus()
  }

  function canRemove(row: PurchaseDraft) {
    if (!row.selected || !productsWithCharges.has(row.product.id) ||
      selectedRows.some((other) => other.product.id === row.product.id && other.key !== row.key)) return true
    setError(dictionary.purchaseDetails.removeChargesFirst)
    return false
  }

  function update(key: string, patch: Partial<Pick<PurchaseDraft, 'quantity' | 'price' | 'vat' | 'selected' | 'manualCost'>>) {
    setRows((previous) => previous.map((row) => row.key === key ? { ...row, ...patch } : row))
  }

  function saveStockChange(save: () => Promise<{ ok: true; data: { id: string } } | { ok: false; error: string }>) {
    setError('')
    quickRestock?.onSavingChange(true)
    startTransition(async () => {
      try {
        const result = await save()
        if (!result.ok) { setError(result.error); return }
        notifySuccess(dictionary, stockOnly ? 'stockAdded' : edit ? 'purchaseUpdated' : 'purchaseRecorded')
        if (quickRestock) quickRestock.onSaved(selectedRows.map(({ product }) => product.id))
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

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const fields = new FormData(event.currentTarget)
    const text = (field: string) => String(fields.get(field) ?? '').trim() || undefined
    if (stockOnly) {
      const result = existingStockBatchSchema.safeParse(selectedRows.map((row, index) => ({
        id: index === 0 ? id : stockIds.get(row.product.id), productId: row.product.id, unitKey: row.unit.key, quantity: Number(row.quantity),
        unitCostSubminor: row.manualCost.trim() ? parseStockCostRate(row.manualCost, market) : undefined,
      })))
      if (!result.success) { setError(copy.invalidRows); return }
      saveStockChange(() => addExistingStockAction(result.data))
      return
    }
    const items = parsedRows.filter((row) => row !== null)
    if (!items.length || items.length !== selectedRows.length) { setError(copy.invalidRows); return }
    if (existing?.directPaymentAccount && registerAmount(funding, existing.directPaymentAccount, total, market) === null) {
      setError(dictionary.funding.invalidSplit)
      return
    }
    if (charges.some(({ method }) => !method)) { setError(dictionary.purchaseDetails.selectChargePayment); return }
    if (!parsedCharges.success || feeTotal + cost > maxStockAmount) { setError(dictionary.purchaseDetails.feesInvalid); return }
    if (existing) {
      const input: PurchaseCorrectionInput = {
        purchaseId: existing.id, expectedUpdatedAt: existing.updatedAt, requestId: id,
        supplierId: supplierId || undefined, supplierRecordId: recordId || undefined,
        registerMinor: existing?.directPaymentAccount && funding !== 'pending' ? registerAmount(funding, existing.directPaymentAccount, total, market) ?? undefined : undefined,
        charges: parsedCharges.data, supplierDate: text('supplierDate'), reference: text('reference'), note: text('note'),
        items: items.map(({ line, priceMinor }, index) => ({
          id: selectedRows[index].itemId, ...line, unitPriceMinor: exactTotal ? Math.round(priceMinor / line.quantity) : priceMinor,
          lineTotalMinor: exactTotal ? priceMinor : undefined,
        })),
      }
      setError('')
      startTransition(async () => {
        const result = await previewPurchaseCorrectionAction(input)
        if (result.ok) setReview({ input, preview: result.data })
        else setError(result.error)
      })
      return
    }
    if (!mode) { setError(copy.selectPayment); return }
    if (mode !== 'paid' && !supplierId) { setError(dictionary.selectPersonRequired); return }
    const paidMinor = mode === 'partial' ? decimalToMinor(text('paid') ?? '', market) : undefined
    if (paidMinor === null) { setError(copy.invalidRows); return }
    if (mode !== 'later' && total && !account) { setError(dictionary.purchaseDetails.selectAccount); return }
    const registerMinor = mode === 'later' ? undefined : registerAmount(funding, account, paidMinor ?? total, market)
    if (registerMinor === null) { setError(dictionary.funding.invalidSplit); return }
    const payment = {
      id, paymentMode: mode, paidMinor, registerMinor, charges: parsedCharges.data, supplierRecordId: recordId || undefined, paymentAccount: mode === 'later' ? undefined : account ?? undefined,
      supplierId: supplierId || undefined, dueDate: text('dueDate'), bankName: text('bankName'),
      transactionReference: text('transactionReference'),
    }
    if (checkout) {
      if ((mode === 'partial' && (!paidMinor || paidMinor >= total)) || (mode === 'later' && !total)) {
        setError(copy.invalidPurchasePayment)
        return
      }
      const result = checkoutPurchaseSchema.safeParse({
        ...payment, supplierDate: text('supplierDate'), items: items.map(({ line, priceMinor }) => ({ ...line, lineTotalMinor: priceMinor })),
      })
      if (!result.success) { setError(copy.invalidRows); return }
      checkout.onSave(result.data)
      return
    }
    saveStockChange(() => postStockPurchaseAction({
      ...payment, items: items.map(({ line, priceMinor }) => ({ ...line, unitPriceMinor: priceMinor })),
      supplierDate: text('supplierDate'), reference: text('reference'), note: text('note'),
    }))
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {quickRestock && (
        <Label className="flex items-start gap-2">
          <Checkbox checked={recordPurchase} disabled={pending} onCheckedChange={(checked) => {
            setRecordPurchase(checked === true)
            setError('')
          }} />
          <span>
            {copy.recordRestockPurchase}
            <span className="mt-1 block text-xs font-normal text-muted-foreground">{copy.stockOnlyHint}</span>
          </span>
        </Label>
      )}
      <section className="space-y-3 rounded-xl bg-card p-4 shadow-sm">
        {!stockOnly && (
          <Label className="grid max-w-xs gap-1.5">
            {copy.supplierDate}
            <Input name="supplierDate" type="date" max={today} required
              defaultValue={existing ? toMarketDateInput(existing.supplierDate ?? existing.postedAt, market) : saved?.supplierDate ?? today} />
            <span className="text-xs font-normal text-muted-foreground">{copy.purchaseDateHint}</span>
          </Label>
        )}
        {!quickRestock && <StockPurchasePicker dictionary={dictionary} options={availableProducts} onSelect={selectProduct} onScan={add} />}
        {!rows.length && <p className="text-sm text-muted-foreground">{copy.restockHint}</p>}
        {rows.map((row) => (
          <StockPurchaseLine key={row.key} dictionary={dictionary} market={market} row={row}
            total={lineAmounts.get(row.key)?.total} chargeMinor={lineAmounts.get(row.key)?.charge} exactTotal={exactTotal} stockOnly={stockOnly}
            chargeFields={!stockOnly && firstUnit.get(row.product.id) === row.key && <StockChargeFields
              productId={row.product.id} dictionary={dictionary} market={market} charges={charges} today={today} onChange={changeCharges} />}
            selectable={quickRestock?.cart} disabled={pending}
            countPrice={quickRestock && stockOnly ? resolveCountPrice(row.product, quickRestock.estimates[row.product.id] ?? {}, row.unit.key) : undefined}
            units={[row, ...activeChoices.filter((choice) => choice.product.id === row.product.id &&
              !rows.some(({ key }) => key === choice.key))]}
            onChange={(patch) => {
              if (patch.selected !== false || canRemove(row)) update(row.key, patch)
            }}
            onRemove={quickRestock ? undefined : () => {
              if (canRemove(row)) setRows((current) => current.filter(({ key }) => key !== row.key))
            }}
            onUnitChange={(choice) => {
              const quantity = checkout || quickRestock?.cart
                ? String(suggestedPurchaseQuantity(Number(row.quantity) * row.unit.pieces, choice.unit.pieces))
                : row.quantity
              setRows((current) => current.map((entry) => entry.key === row.key ? { ...draft(choice, quantity), itemId: entry.itemId } : entry))
            }} />
        ))}
        {!stockOnly && <div className="flex flex-wrap gap-5 rounded-lg bg-primary/10 p-3 text-sm">
          <span>{dictionary.purchaseDetails.goods} <strong className="ml-1 tabular-nums">{money(total)}</strong></span>
          {charges.length > 0 && <span>{dictionary.purchaseDetails.charges} <strong className="ml-1 tabular-nums">{money(feeTotal)}</strong></span>}
          <span>{dictionary.purchaseDetails.stockCost} <strong className="ml-1 tabular-nums">{money(cost + feeTotal)}</strong></span>
        </div>}
      </section>
      {!stockOnly && !!selectedRows.length && <StockChargeFields dictionary={dictionary} market={market} charges={charges} today={today} onChange={changeCharges} />}
      {!stockOnly && <StockPurchasePayment account={account} market={market} recordId={recordId} onRecordChange={setRecordId}
        funding={funding} onFundingChange={setFunding} directAccount={existing?.directPaymentAccount} editing={!!edit} direct={!!existing?.directPaymentAccount} dictionary={dictionary} mode={mode} onAccountChange={setAccount}
        onModeChange={setMode} people={people} supplierId={supplierId} onSupplierChange={(id) => { setSupplierId(id); setRecordId('') }} today={today} total={total}
        defaults={saved ? {
          paid: saved.paidMinor == null ? undefined : minorToDecimal(saved.paidMinor, market),
          dueDate: saved.dueDate, bankName: saved.bankName, transactionReference: saved.transactionReference,
        } : undefined} />}
      {!quickRestock && !checkout && <section className="grid gap-3 rounded-xl bg-card p-4 shadow-sm sm:grid-cols-2">
        <Label className="grid gap-1.5">{copy.supplierReference}<Input name="reference" maxLength={120} defaultValue={existing?.reference ?? ''} /></Label>
        <Label className="grid gap-1.5">{dictionary.note}<Textarea name="note" maxLength={500} defaultValue={existing?.note ?? ''} /></Label>
      </section>}
      <div className="space-y-3">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!edit && !checkout && !stockOnly && <p className="text-sm text-muted-foreground">{copy.postedHint}</p>}
        <PurchaseActions className={checkout || quickRestock ? undefined : 'flex flex-wrap gap-2'}>
          {checkout || quickRestock
            ? <Button type="button" variant="cancel" onClick={checkout?.onCancel ?? quickRestock?.onCancel} disabled={pending}>{dictionary.cancel}</Button>
            : <Link href={existing ? `/stock/purchases/${existing.id}` : "/stock/purchases"} className={buttonVariants({ variant: 'cancel', size: 'lg' })}>{dictionary.cancel}</Link>}
          <Button variant={checkout?.saved ? 'success' : 'add'} size="xl" type="submit" disabled={pending || !selectedRows.length}>
            {checkout ? copy.addPurchaseToSale : pending ? dictionary.saving : stockOnly ? copy.addExistingStock : edit ? dictionary.purchaseDetails.editing : dictionary.save}
          </Button>
        </PurchaseActions>
      </div>
      {review && <PurchaseCorrectionReview preview={review.preview} dictionary={dictionary} money={money} pending={pending} error={error}
        onCancel={() => { setReview(null); setError('') }}
        onConfirm={() => saveStockChange(() => correctStockPurchaseAction({ ...review.input, confirmDirectPayment: true }, review.preview.fingerprint))} />}
    </form>
  )
}
