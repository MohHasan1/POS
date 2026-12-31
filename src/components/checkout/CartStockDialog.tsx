'use client'

import { ArrowLeft, PackagePlus, ShoppingBag } from 'lucide-react'
import { useState } from 'react'

import { StockPurchaseForm } from '@/components/stock/StockPurchaseForm'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import type { CartStockLine, CartStockSuggestion } from '@/lib/cart-stock'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { ProductSummary } from '@/lib/pos-types'
import type { CheckoutPurchaseInput } from '@/lib/stock'
import type { MoneyPerson } from '@/payload-types'

import { QuickRestockForm } from './CheckoutQuickRestock'

export function CheckoutPurchaseSummary({ purchase, dictionary, market, locale }: {
  purchase: CheckoutPurchaseInput
  dictionary: Dictionary
  market: MarketProfile
  locale: string
}) {
  const total = purchase.items.reduce((sum, { lineTotalMinor }) => sum + lineTotalMinor, 0)
  return <p className="text-sm tabular-nums"><span className="text-muted-foreground">{dictionary.stock.purchaseForSale}</span>
    {' · '}<strong>{formatMoney(total, market, locale)}</strong>
    {!!purchase.charges?.length && <> · {dictionary.purchaseDetails.charges} <strong>
      {formatMoney(purchase.charges.reduce((sum, fee) => sum + fee.amountMinor, 0), market, locale)}
    </strong></>}</p>
}

type StockMode = 'choose' | 'restock' | 'purchase'

export function CartStockDialog({
  cart, restockIds, suggestions, products, requestedPieces, dictionary, market, locale,
  people, today, purchase, disabled, historical, invalidPurchase, onChange, onRestocked,
}: {
  cart: CartStockLine[]
  restockIds: string[]
  suggestions: CartStockSuggestion[]
  products: ProductSummary[]
  requestedPieces: ReadonlyMap<string, number>
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  people: MoneyPerson[]
  today: string
  purchase: CheckoutPurchaseInput | null
  disabled: boolean
  historical: boolean
  invalidPurchase: boolean
  onChange: (purchase: CheckoutPurchaseInput | null) => void
  onRestocked: (productIds: string[]) => void
}) {
  const [mode, setMode] = useState<StockMode | null>(null)
  const [saving, setSaving] = useState(false)
  const copy = dictionary.stock
  const canRestock = restockIds.length > 0
  const canBuy = !historical && suggestions.length > 0
  const canChoose = canRestock && canBuy
  const purchaseIds = new Set(suggestions.map(({ productId }) => productId))
  const eligible = products.filter(({ id }) => purchaseIds.has(id))
  const purchaseTitle = purchase ? copy.editCheckoutPurchase : copy.buyForSale
  const close = () => setMode(null)

  function openDialog() {
    setMode(canChoose ? 'choose' : canRestock ? 'restock' : 'purchase')
  }

  return (
    <div className="space-y-2 border-b p-3">
      <Dialog open={mode !== null} onOpenChange={(open) => {
        if (saving) return
        if (open) openDialog()
        else close()
      }}>
        <DialogTrigger disabled={disabled || (!canRestock && !canBuy)}
          render={<Button type="button" variant="restock" size="lg" className="w-full" />}>
          <PackagePlus aria-hidden="true" />
          {copy.restockCart}
        </DialogTrigger>
        <DialogContent size={mode === 'choose' ? 'md' : 'wide'} showCloseButton={!saving}>
          <DialogHeader>
            <DialogTitle>{mode === 'purchase' ? purchaseTitle : copy.restockCart}</DialogTitle>
            <DialogDescription>
              {mode === 'purchase' ? copy.buyForSaleDescription
                : mode === 'restock' ? copy.restockCartDescription : copy.chooseRestock}
            </DialogDescription>
          </DialogHeader>
          {mode === 'choose' && (
            <div className="grid gap-3">
              <Button type="button" variant="outline" onClick={() => setMode('restock')}
                className="h-auto justify-start gap-3 p-3 text-left whitespace-normal">
                <PackagePlus aria-hidden="true" />
                <span className="space-y-1">
                  <span className="block font-semibold">{copy.restockNow}</span>
                  <span className="block text-sm font-normal text-muted-foreground">{copy.restockNowHint}</span>
                </span>
              </Button>
              <Button type="button" variant="outline" onClick={() => setMode('purchase')}
                className="h-auto justify-start gap-3 p-3 text-left whitespace-normal">
                <ShoppingBag aria-hidden="true" />
                <span className="space-y-1">
                  <span className="block font-semibold">{purchaseTitle}</span>
                  <span className="block text-sm font-normal text-muted-foreground">{copy.buyForSaleHint}</span>
                </span>
              </Button>
            </div>
          )}
          {canChoose && mode && mode !== 'choose' && (
            <Button type="button" variant="ghost" size="sm" className="justify-self-start"
              disabled={saving} onClick={() => setMode('choose')}>
              <ArrowLeft aria-hidden="true" />{copy.backToRestockOptions}
            </Button>
          )}
          {mode === 'restock' && (
            <QuickRestockForm dictionary={dictionary} market={market} people={people} today={today}
              request={{ cart, productIds: restockIds }} returnPath={historical ? '/historical-sales' : '/checkout'}
              onCancel={close} onSavingChange={setSaving} onSaved={(ids) => { onRestocked(ids); close() }} />
          )}
          {mode === 'purchase' && (
            <StockPurchaseForm dictionary={dictionary} market={market} people={people} products={eligible}
              prices={{}} today={today}
              checkout={{ saved: purchase, requestedPieces, suggestions, onCancel: close,
                onSave: (draft) => { onChange(draft); close() } }} />
          )}
        </DialogContent>
      </Dialog>
      {purchase && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CheckoutPurchaseSummary purchase={purchase} dictionary={dictionary} market={market} locale={locale} />
          <Button type="button" size="sm" variant="destructive-subtle" disabled={disabled} onClick={() => onChange(null)}>
            {copy.removeCheckoutPurchase}
          </Button>
        </div>
      )}
      {purchase && <p className="text-xs text-muted-foreground">{copy.restockConflict}</p>}
      {!historical && restockIds.some((id) => !purchaseIds.has(id)) && (
        <p className="text-xs text-muted-foreground">{copy.alreadyRestocked}</p>
      )}
      {invalidPurchase && <p role="alert" className="text-sm text-destructive">{copy.purchaseNoLongerMatches}</p>}
    </div>
  )
}
