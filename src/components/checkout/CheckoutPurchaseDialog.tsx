'use client'

import { Pencil } from 'lucide-react'
import { useState } from 'react'

import { StockPurchaseForm } from '@/components/stock/StockPurchaseForm'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import { formatMoney } from '@/lib/money'
import type { ProductSummary } from '@/lib/pos-types'
import { stockUnits, type CheckoutPurchaseInput } from '@/lib/stock'
import type { MoneyPerson } from '@/payload-types'

import type { CartItem } from './checkout-cart'

export function CheckoutPurchaseSummary({ purchase, dictionary, market, locale }: {
  purchase: CheckoutPurchaseInput
  dictionary: Dictionary
  market: MarketProfile
  locale: string
}) {
  const total = purchase.items.reduce((sum, { lineTotalMinor }) => sum + lineTotalMinor, 0)
  return <p className="text-sm tabular-nums"><span className="text-muted-foreground">{dictionary.stock.purchaseForSale}</span>
    {' · '}<strong>{formatMoney(total, market, locale)}</strong></p>
}

export function CheckoutPurchaseDialog({ cart, products, requestedPieces, dictionary, market, locale,
  people, today, purchase, disabled, onChange }: {
  cart: CartItem[]
  products: ProductSummary[]
  requestedPieces: ReadonlyMap<string, number>
  dictionary: Dictionary
  market: MarketProfile
  locale: string
  people: MoneyPerson[]
  today: string
  purchase: CheckoutPurchaseInput | null
  disabled: boolean
  onChange: (purchase: CheckoutPurchaseInput | null) => void
}) {
  const [open, setOpen] = useState(false)
  const copy = dictionary.stock
  const eligible = products.filter((product) => requestedPieces.has(product.id) && product.active && product.trackStock &&
    stockUnits(product).some(({ buy }) => buy))
  if (!eligible.length && !purchase) return null

  const preferredUnits = new Map<string, string>()
  for (const item of cart) {
    if (item.productId && item.stockUnitKey && !preferredUnits.has(item.productId)) preferredUnits.set(item.productId, item.stockUnitKey)
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger disabled={disabled || !eligible.length} render={<Button type="button" variant={purchase ? 'outline' : 'add'} />}>
          {purchase && <Pencil aria-hidden="true" />}
          {purchase ? copy.editCheckoutPurchase : copy.buyForSale}
        </DialogTrigger>
        <DialogContent size="wide">
          <DialogHeader>
            <DialogTitle>{copy.buyForSale}</DialogTitle>
            <DialogDescription>{copy.buyForSaleDescription}</DialogDescription>
          </DialogHeader>
          {open && <StockPurchaseForm dictionary={dictionary} market={market} people={people} products={eligible}
            prices={{}} initialProductId={eligible.length === 1 ? eligible[0].id : undefined} today={today}
            checkout={{ saved: purchase, requestedPieces, preferredUnits, onCancel: () => setOpen(false),
              onSave: (draft) => { onChange(draft); setOpen(false) } }} />}
        </DialogContent>
      </Dialog>
      {purchase && <>
        <CheckoutPurchaseSummary purchase={purchase} dictionary={dictionary} market={market} locale={locale} />
        <Button type="button" size="sm" variant="destructive-subtle" disabled={disabled} onClick={() => onChange(null)}>{copy.removeCheckoutPurchase}</Button>
      </>}
    </div>
  )
}
