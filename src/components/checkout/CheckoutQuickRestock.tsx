'use client'

import { useEffect, useState } from 'react'

import { getQuickRestockDetailsAction } from '@/actions/stock'
import { StockPurchaseForm } from '@/components/stock/StockPurchaseForm'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { cartStockSuggestions, type CartStockLine } from '@/lib/cart-stock'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile } from '@/lib/market'
import type { ProductSummary } from '@/lib/pos-types'
import { stockUnits, suggestedPurchaseQuantity } from '@/lib/stock'
import type { MoneyPerson } from '@/payload-types'

type SingleRestock = { productId: string; preferredUnitKey?: string; requestedPieces: number }
type RestockRequest = { cart: CartStockLine[]; productIds: string[] } | SingleRestock

export type QuickRestockDetails = {
  dictionary: Dictionary
  market: MarketProfile
  people: MoneyPerson[]
  request: RestockRequest
  onRestocked: (productIds: string[]) => void
  returnPath: '/checkout' | '/historical-sales'
  today: string
}

export function QuickRestockForm({
  dictionary, market, people, request: initialRequest, returnPath, today, onCancel, onSaved, onSavingChange,
}: Omit<QuickRestockDetails, 'onRestocked'> & { onCancel: () => void; onSaved: (ids: string[]) => void; onSavingChange: (saving: boolean) => void }) {
  const [request] = useState(initialRequest)
  const [details, setDetails] = useState<Awaited<ReturnType<typeof getQuickRestockDetailsAction>> | 'failed' | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)

  useEffect(() => {
    let active = true
    const ids = 'cart' in request ? request.productIds : [request.productId]
    void getQuickRestockDetailsAction(ids, returnPath).then(
      (result) => { if (active) setDetails(result) },
      () => { if (active) setDetails('failed') },
    )
    return () => { active = false }
  }, [request, returnPath, loadAttempt])

  if (details === null) return <p role="status" className="text-muted-foreground">{dictionary.loading}</p>
  if (details === 'failed') {
    return (
      <div className="space-y-2">
        <p role="alert" className="text-destructive">{dictionary.genericError}</p>
        <Button type="button" variant="outline" onClick={() => { setDetails(null); setLoadAttempt((attempt) => attempt + 1) }}>
          {dictionary.stock.retryRestock}
        </Button>
      </div>
    )
  }
  if (!details.ok) return <p role="alert" className="text-destructive">{dictionary.stock.quickRestockUnavailable}</p>

  const suggestions = 'cart' in request
    ? cartStockSuggestions(details.products, request.cart, 'restock')
    : singleRestock(details.products[0], request)
  if (!suggestions.length) return <p role="alert" className="text-destructive">{dictionary.stock.quickRestockUnavailable}</p>
  return <StockPurchaseForm dictionary={dictionary} market={market} people={people} prices={details.prices}
    products={details.products} today={today}
    quickRestock={{ cart: 'cart' in request, suggestions, estimates: details.estimates, onCancel, onSaved, onSavingChange }} />
}

function singleRestock(product: ProductSummary, request: SingleRestock) {
  const units = stockUnits(product).filter(({ buy }) => buy)
  const unit = units.find(({ key }) => key === request.preferredUnitKey) ?? units[0]
  return [{ productId: product.id, unitKey: unit.key,
    quantity: suggestedPurchaseQuantity(request.requestedPieces - (product.stockOnHand ?? 0), unit.pieces) }]
}

export function CheckoutQuickRestock({ disabled, ...details }: QuickRestockDetails & { disabled: boolean }) {
  const { dictionary } = details
  const copy = dictionary.stock
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (saving) return
      setOpen(next)
    }}>
      <DialogTrigger disabled={disabled} render={<Button type="button" size="sm" variant="add" />}>
        {copy.quickRestock}
      </DialogTrigger>
      <DialogContent size="wide" showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>{copy.quickRestock}</DialogTitle>
          <DialogDescription>{copy.quickRestockDescription}</DialogDescription>
        </DialogHeader>
        {open && <QuickRestockForm {...details} onCancel={() => setOpen(false)} onSavingChange={setSaving}
          onSaved={(ids) => { details.onRestocked(ids); setOpen(false) }} />}
      </DialogContent>
    </Dialog>
  )
}
