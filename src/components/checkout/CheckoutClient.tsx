'use client'

import {
  ChevronDown,
  ChevronUp,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'

import { finalizeInvoiceAction } from '@/actions/checkout'
import { recordHistoricalSaleAction } from '@/actions/historical-sales'
import { EmployeeSelector } from '@/components/employees/EmployeeSelector'
import { createSaleSettlementDraft, SaleSettlementPanel, saleSettlementInput } from '@/components/money/SaleSettlementPanel'
import { CashAccountSelector } from '@/components/cash/CashAccountSelector'
import { StockSaleWarning } from '@/components/stock/StockSaleWarning'
import type { CashAccount } from '@/lib/cash'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { dateInputToISOString, formatMarketDate, todayDateInput } from '@/lib/calendar'
import { estimateCartCosts, type CheckoutStockCosts } from '@/lib/checkout-cost'
import { previewCheckoutPurchase } from '@/lib/checkout-purchase-preview'
import type { Dictionary, Locale } from '@/lib/localization'
import { localizedName, marketLocale, normalizedTranslations, type MarketProfile, type SecondaryLanguage } from '@/lib/market'
import { decimalToMinor, formatMoney, minorToDecimal } from '@/lib/money'
import {
  DEFAULT_INVOICE_ADDRESS,
  type BuyerInput,
  type EmployeeSummary,
  type ProductSummary,
} from '@/lib/pos-types'
import type { ProductBuyingEstimates } from '@/lib/product-pricing'
import { applyInvoiceSubtotal, calculateInvoiceTotals, calculateLine, maxAdjustedSubtotalMinor } from '@/lib/vat'
import { findScan, stockSalePiecesByProduct, stockShortages, stockUnits, type CheckoutPurchaseInput } from '@/lib/stock'
import { pieceDefinition, stockPricePerUnit, stockUnitLabel, type StockUnitDefinitionSummary } from '@/lib/stock-unit-definitions'
import type { MoneyPerson } from '@/payload-types'

import { updateCartItemPricing, type CartItem, type ReplacementDraft } from './checkout-cart'
import { CheckoutCustomProductDialog } from './CheckoutCustomProductDialog'
import { CheckoutLineTotals } from './CheckoutLineTotals'
import { CheckoutProductList } from './CheckoutProductList'
import { CheckoutProductNames } from './CheckoutProductNames'
import { CheckoutPurchaseDialog, CheckoutPurchaseSummary } from './CheckoutPurchaseDialog'
import { CheckoutQuickRestock } from './CheckoutQuickRestock'
import { CheckoutTotalAdjustment } from './CheckoutTotalAdjustment'
import { CheckoutBuyingPrice, CheckoutCostValue, sellingPriceLabel } from './CheckoutUnitPrices'

function itemSecondaryName(item: CartItem, language: SecondaryLanguage) {
  return localizedName(
    normalizedTranslations(item.translations, {
      ar: item.descriptionArabic,
      bn: item.descriptionBangla,
    }),
    language,
  )
}

export function CheckoutClient({
  autoTranslateProducts,
  buyingEstimates,
  defaultSaleDate,
  defaultEmployeeId,
  defaultPriceIncludesVat,
  dictionary,
  employees,
  locale,
  market,
  people = [],
  products,
  replacement,
  saleMode = 'checkout',
  secondaryLanguage,
  settingsReady,
  stockCosts,
  stockUnitDefinitions,
}: {
  autoTranslateProducts: boolean
  buyingEstimates?: ProductBuyingEstimates
  defaultSaleDate?: string
  defaultEmployeeId?: string
  defaultPriceIncludesVat: boolean
  dictionary: Dictionary
  employees: EmployeeSummary[]
  locale: Locale
  market: MarketProfile
  people?: MoneyPerson[]
  products: ProductSummary[]
  replacement?: ReplacementDraft
  saleMode?: 'checkout' | 'historical'
  secondaryLanguage: SecondaryLanguage
  settingsReady: boolean
  stockCosts?: CheckoutStockCosts
  stockUnitDefinitions: StockUnitDefinitionSummary[]
}) {
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [scanError, setScanError] = useState(false)
  const [deductHistoricalStock, setDeductHistoricalStock] = useState(false)
  const [cart, setCart] = useState<CartItem[]>(replacement?.cart ?? [])
  const [purchaseDraft, setPurchaseDraft] = useState<CheckoutPurchaseInput | null>(null)
  const [invoiceType, setInvoiceType] = useState<'sales' | 'simplified' | 'standard'>(
    replacement?.invoiceType ?? (market.taxMode === 'none' ? 'sales' : 'simplified'),
  )
  const [buyer, setBuyer] = useState<BuyerInput>(replacement?.buyer ?? { address: DEFAULT_INVOICE_ADDRESS })
  const [employeeId, setEmployeeId] = useState<string | null>(replacement ? employees.find(({ id }) => id === replacement.employeeId)?.id ?? null : defaultEmployeeId || null)
  const [externalReference, setExternalReference] = useState('')
  const [saleDate, setSaleDate] = useState(defaultSaleDate || '')
  const [priceInputs, setPriceInputs] = useState<Record<string, string>>({})
  const [quantityInputs, setQuantityInputs] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [saleConfirmationOpen, setSaleConfirmationOpen] = useState(false)
  const [adjustedSubtotal, setAdjustedSubtotal] = useState<string | null>(null)
  const [cashAccount, setCashAccount] = useState<CashAccount>('cash')
  const [bankPending, setBankPending] = useState(false)
  const [historicalSuccess, setHistoricalSuccess] = useState(false)
  const [cartActivity, setCartActivity] = useState<{
    id: number
    itemKey: string
  } | null>(null)
  const [highlightedItemKey, setHighlightedItemKey] = useState<string | null>(null)
  const [cartScrollState, setCartScrollState] = useState({
    hasOverflow: false,
    canScrollUp: false,
    canScrollDown: false,
  })
  const cartActivityId = useRef(0)
  const cartScrollContainer = useRef<HTMLDivElement>(null)
  const cartItemElements = useRef(new Map<string, HTMLDivElement>())
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const saleToday = todayDateInput(market)
  const [settlement, setSettlement] = useState(() => ({
    ...createSaleSettlementDraft(defaultSaleDate || saleToday),
    personId: people.find(({ id }) => id === replacement?.personId)?.id ?? '',
  }))
  const [replacementReason, setReplacementReason] = useState(dictionary.invoiceCredit.replaceReason)
  const [refundNow, setRefundNow] = useState(false)
  const [pending, startTransition] = useTransition()

  const query = search.trim().toLocaleLowerCase()
  const filtered = products.filter((product) =>
    [product.nameEnglish, product.nameBangla, product.nameArabic, product.sku,
      ...stockUnits(product).flatMap(({ code, externalCode }) => [code, externalCode])]
      .filter(Boolean)
      .some((value) => value!.toLocaleLowerCase().includes(query)),
  )
  const historical = saleMode === 'historical'
  const purchase = historical || replacement ? null : purchaseDraft
  const unadjustedLines = cart.map((item) => calculateLine(item, item.lineSubtotalMinor))
  const originalSubtotalMinor = unadjustedLines.reduce((sum, item) => sum + item.netMinor, 0)
  const canAdjustTotal = originalSubtotalMinor > 0
  const parsedSubtotal = canAdjustTotal && adjustedSubtotal !== null ? decimalToMinor(adjustedSubtotal, market) : null
  const adjustedSubtotalMinor = parsedSubtotal !== null && parsedSubtotal <= maxAdjustedSubtotalMinor ? parsedSubtotal : null
  const invalidAdjustedTotal = canAdjustTotal && adjustedSubtotal !== null && adjustedSubtotalMinor === null
  const calculated = applyInvoiceSubtotal(unadjustedLines, adjustedSubtotalMinor ?? undefined)
  const deductFromStock = !historical || deductHistoricalStock
  const requestedStock = stockSalePiecesByProduct(cart)
  const stockPreview = previewCheckoutPurchase(products, stockCosts, requestedStock, purchase)
  const cartCosts = stockPreview.costs ? estimateCartCosts(stockPreview.costs, cart, deductFromStock) : []
  const invalidPurchase = purchase?.items.some(({ productId, unitKey }) => !requestedStock.has(productId) ||
    !products.some((product) => product.id === productId && product.active && product.trackStock &&
      stockUnits(product).some(({ key, buy }) => key === unitKey && buy)))
  const totals = calculateInvoiceTotals(calculated)
  const replacementCollection = totals.totalMinor - (replacement?.vatExcluded ? totals.vatMinor : 0)
  const carried = Math.min(replacement?.paidMinor ?? 0, replacementCollection)
  const remainder = replacementCollection - carried
  const excess = (replacement?.paidMinor ?? 0) - carried
  const settlementTotals = replacement ? { totalMinor: remainder, vatMinor: 0 } : totals
  const showPaymentAccount = !historical && (replacement
    ? (remainder > 0 && !settlement.enabled) || (excess > 0 && refundNow)
    : !settlement.enabled && totals.totalMinor > 0)
  const cartQuantityMilliunits = cart.reduce((total, item) => total + item.quantityMilliunits * (item.piecesPerUnit ?? 1), 0)
  const cartQuantity = new Intl.NumberFormat(locale === 'bn' ? 'bn-BD' : 'en-US', {
    maximumFractionDigits: 3,
  }).format(cartQuantityMilliunits / 1000)
  const uniqueProductCount = new Set(cart.map((item) => item.productId ?? item.key)).size
  const availableStock = replacement ? stockPreview.products.map((product) => ({
    ...product, stockOnHand: (product.stockOnHand ?? 0) + (replacement.restoredPieces[product.id] ?? 0),
  })) : stockPreview.products
  const shortages = deductFromStock ? stockShortages(availableStock, cart) : []
  const moneyLocale = marketLocale(market, locale)
  const historicalDateLabel =
    historical && saleDate
      ? formatMarketDate(dateInputToISOString(saleDate, market), market, moneyLocale)
      : ''

  const activityId = cartActivity?.id
  const activityItemKey = cartActivity?.itemKey

  const syncCartScrollState = useCallback((element: HTMLDivElement) => {
    const hasOverflow = element.scrollHeight > element.clientHeight + 1
    const canScrollUp = hasOverflow && element.scrollTop > 1
    const canScrollDown =
      hasOverflow && element.scrollTop + element.clientHeight < element.scrollHeight - 1

    setCartScrollState((current) =>
      current.hasOverflow === hasOverflow &&
      current.canScrollUp === canScrollUp &&
      current.canScrollDown === canScrollDown
        ? current
        : { hasOverflow, canScrollUp, canScrollDown },
    )
  }, [])

  useEffect(() => {
    const element = cartScrollContainer.current
    if (!element) return

    const frame = window.requestAnimationFrame(() => syncCartScrollState(element))
    const handleResize = () => syncCartScrollState(element)
    window.addEventListener('resize', handleResize)

    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', handleResize)
    }
  }, [cart.length, syncCartScrollState])

  useEffect(() => {
    if (activityId === undefined || !activityItemKey) return

    const focusTimer = window.setTimeout(() => {
      const itemElement = cartItemElements.current.get(activityItemKey)
      if (!itemElement) return

      itemElement.focus({ preventScroll: true })
      itemElement.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        block: 'nearest',
      })
    }, 150)
    const highlightTimer = window.setTimeout(() => {
      setHighlightedItemKey((current) => (current === activityItemKey ? null : current))
      setCartActivity((current) => (current?.id === activityId ? null : current))
    }, 1800)

    return () => {
      window.clearTimeout(focusTimer)
      window.clearTimeout(highlightTimer)
    }
  }, [activityId, activityItemKey])

  function revealCartItem(itemKey: string) {
    cartActivityId.current += 1
    setHighlightedItemKey(itemKey)
    setCartActivity({ id: cartActivityId.current, itemKey })
  }

  function scrollCart(direction: 'up' | 'down') {
    const element = cartScrollContainer.current
    if (!element) return

    element.scrollBy({
      top: (direction === 'down' ? 1 : -1) * Math.max(140, element.clientHeight * 0.7),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }

  function addProduct(product: ProductSummary, unit: ReturnType<typeof stockUnits>[number], quantityMilliunits = 1000) {
    const key = `product:${product.id}:${unit.key}`
    setQuantityInputs((current) => {
      const next = { ...current }
      delete next[key]
      return next
    })
    setCart((current) => {
      const existing = current.find((item) => item.key === key)
      if (existing) {
        return current.map((item) =>
          item.key === key ? updateCartItemPricing(item, { quantityMilliunits: item.quantityMilliunits + quantityMilliunits }) : item,
        )
      }
      return [
        ...current,
        {
          key,
          productId: product.id,
          descriptionEnglish: product.nameEnglish,
          descriptionBangla: product.nameBangla || undefined,
          descriptionArabic: product.nameArabic || product.nameEnglish,
          translations: normalizedTranslations(product.translations, {
            ar: product.nameArabic,
            bn: product.nameBangla,
          }),
          unitPriceMinor: unit.priceMinor,
          unitCostMinor: product.unitCostMinor,
          ...(product.trackStock && { stockUnitKey: unit.key, stockUnitName: unit.name, piecesPerUnit: unit.pieces }),
          quantityMilliunits,
          vatCategory: market.taxMode === 'none' ? 'exempt' : product.vatCategory,
          priceIncludesVat: market.taxMode === 'none' ? false : product.priceIncludesVat,
        },
      ]
    })
    revealCartItem(key)
  }

  function addCustom(item: CartItem) {
    setCart((current) => [...current, item])
    revealCartItem(item.key)
  }

  function updateItem(key: string, changes: Partial<CartItem>) {
    setCart((current) => current.map((item) => item.key === key ? updateCartItemPricing(item, changes) : item))
  }

  function updateQuantity(key: string, delta: number) {
    setQuantityInputs((current) => {
      const next = { ...current }
      delete next[key]
      return next
    })
    setCart((current) =>
      current
        .map((item) =>
          item.key === key
            ? updateCartItemPricing(item, { quantityMilliunits: item.quantityMilliunits + delta })
            : item,
        )
        .filter((item) => item.quantityMilliunits > 0),
    )
  }

  function removeItem(key: string) {
    setCart((current) => current.filter((item) => item.key !== key))
    setPriceInputs((current) => {
      const next = { ...current }
      delete next[key]
      return next
    })
    setQuantityInputs((current) => {
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  function updateHistoricalSaleDate(date: string) {
    setSaleDate(date)
    setSettlement((current) => ({
      ...current,
      payment: {
        ...current.payment,
        transferDate: current.payment.transferDate === saleDate ? date : current.payment.transferDate,
        chequeDate: current.payment.chequeDate === saleDate ? date : current.payment.chequeDate,
      },
    }))
  }

  function closeSaleConfirmation() {
    setSaleConfirmationOpen(false)
    setAdjustedSubtotal(null)
  }

  function finalize() {
    if (invalidAdjustedTotal || invalidPurchase) return
    const parsedSettlement = saleSettlementInput(replacement && !remainder ? { ...settlement, enabled: false } : settlement, settlementTotals, market, dictionary)
    if (parsedSettlement.error) {
      setError(parsedSettlement.error)
      return
    }
    setError('')
    setHistoricalSuccess(false)
    startTransition(async () => {
      const items = cart.map((item) => ({
        productId: item.productId,
        stockUnitKey: item.stockUnitKey,
        descriptionEnglish: item.productId ? undefined : item.descriptionEnglish,
        descriptionBangla: item.productId ? undefined : item.descriptionBangla,
        descriptionArabic: item.productId ? undefined : item.descriptionArabic,
        unitPriceMinor: item.unitPriceMinor,
        lineSubtotalMinor: item.lineSubtotalMinor,
        quantityMilliunits: item.quantityMilliunits,
        vatCategory: item.productId ? undefined : item.vatCategory,
        priceIncludesVat: item.productId ? undefined : item.priceIncludesVat,
        translations: item.productId ? undefined : item.translations,
      }))
      const result = historical
        ? await recordHistoricalSaleAction({
            adjustedTotalMinor: adjustedSubtotalMinor ?? undefined,
            customerPersonId: settlement.personId || undefined,
            deductHistoricalStock,
            employeeId,
            externalReference,
            idempotencyKey,
            items,
            saleDate,
            settlement: parsedSettlement.settlement,
          })
        : await finalizeInvoiceAction({
            adjustedSubtotalMinor: adjustedSubtotalMinor ?? undefined,
            customerPersonId: settlement.personId || undefined,
            cashAccount: !parsedSettlement.settlement ? cashAccount : undefined,
            bankPending: (!replacement || remainder > 0) && !parsedSettlement.settlement && cashAccount === 'bank' && bankPending,
            employeeId,
            idempotencyKey,
            invoiceType,
            buyer: invoiceType === 'standard' ? buyer : undefined,
            items,
            settlement: parsedSettlement.settlement,
            purchase: purchase ?? undefined,
            correction: replacement ? {
              invoiceId: replacement.invoiceId, kind: 'replace', requestId: idempotencyKey, reason: replacementReason,
              expectedCreditMinor: replacement.creditMinor, expectedPaidMinor: replacement.paidMinor,
              refundAccount: refundNow && excess > 0 ? cashAccount : undefined,
            } : undefined,
          })
      if (!result.ok || !result.data) {
        setError(result.ok ? 'Unable to open the saved invoice.' : result.error)
        return
      }
      if (historical) {
        setCart([])
        setPriceInputs({})
        setQuantityInputs({})
        setExternalReference('')
        setIdempotencyKey(crypto.randomUUID())
        setSettlement(createSaleSettlementDraft(saleDate))
        setDeductHistoricalStock(false)
        closeSaleConfirmation()
        setHistoricalSuccess(true)
        return
      }
      closeSaleConfirmation()
      router.push(`/invoices/${result.data.id}`)
    })
  }

  return (
    <>
      {replacement && <div className="rounded-lg bg-muted px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>{dictionary.invoiceCredit.replacement} · {replacement.invoiceNumber}</strong>
          <Link href={`/invoices/${replacement.invoiceId}`} className="underline underline-offset-4">{dictionary.cancel}</Link>
        </div>
        {replacement.missingItems && <p className="mt-1 text-muted-foreground">{dictionary.invoiceCredit.missingItems}</p>}
      </div>}
      <div className="grid items-start gap-4 lg:h-[calc(100dvh-10rem)] lg:min-h-[32rem] lg:grid-cols-[minmax(0,1fr)_420px]">
      <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card lg:h-full">
        <div className="border-b p-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-2 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                className="pl-8"
                type="search"
                placeholder={dictionary.stock.scanSearch}
                aria-label={dictionary.stock.scanSearch}
                value={search}
                onChange={(event) => { setSearch(event.target.value); setScanError(false) }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || !search.trim()) return
                  const match = findScan(products, search, 'sell')
                  if (match) {
                    event.preventDefault()
                    addProduct(match.product, match.unit)
                    setSearch('')
                    setScanError(false)
                  } else {
                    setScanError(true)
                  }
                }}
              />
            </div>
            <CheckoutCustomProductDialog
              autoTranslateProducts={autoTranslateProducts}
              defaultPriceIncludesVat={defaultPriceIncludesVat}
              dictionary={dictionary}
              market={market}
              secondaryLanguage={secondaryLanguage}
              onAddCustom={addCustom}
              onAddProduct={addProduct}
              stockUnitDefinitions={stockUnitDefinitions}
            />
          </div>
          {scanError && <p role="status" className="mt-1 text-xs text-destructive">{dictionary.stock.invalidCode}</p>}
          <p className="mt-1.5 text-xs text-muted-foreground" aria-live="polite">
            {dictionary.productsAvailable.replace('{count}', String(filtered.length))}
          </p>
        </div>
        <CheckoutProductList buyingEstimates={buyingEstimates} dictionary={dictionary} market={market} moneyLocale={moneyLocale}
          onAdd={addProduct} products={filtered} secondaryLanguage={secondaryLanguage} />
      </section>

      <aside className="flex min-h-0 flex-col overflow-clip rounded-lg border bg-card lg:sticky lg:top-20 lg:h-full lg:self-start">
        <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 border-b bg-muted p-3 lg:top-0">
          <h2 className="mr-auto flex items-center gap-2 font-medium">
            <ShoppingCart className="size-4" aria-hidden="true" />
            {dictionary.cart}
          </h2>
          <Badge
            key={cartQuantityMilliunits}
            variant="secondary"
            className="animate-in zoom-in-75 duration-200 tabular-nums"
          >
            {dictionary.cartProducts}: {cartQuantity}
          </Badge>
          <Badge variant="outline" className="tabular-nums">
            {dictionary.uniqueProducts}: {uniqueProductCount}
          </Badge>
        </div>
        {historical ? (
          <div className="border-b bg-card p-3 text-sm font-medium">
            {dictionary.historicalPaperSale}
          </div>
        ) : market.taxMode === 'saudiVat' ? <div className="border-b bg-card p-2">
          <div
            className="grid grid-cols-2 rounded-md bg-muted p-1"
            role="radiogroup"
            aria-label={dictionary.invoiceType}
          >
            {(['simplified', 'standard'] as const).map((type) => (
              <button
                key={type}
                type="button"
                role="radio"
                aria-checked={invoiceType === type}
                className={`rounded-sm px-2 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  invoiceType === type
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
                onClick={() => setInvoiceType(type)}
              >
                {type === 'simplified' ? dictionary.simplifiedInvoice : dictionary.standardInvoice}
              </button>
            ))}
          </div>
        </div> : <div className="border-b bg-card p-3 text-sm font-medium">{dictionary.salesInvoice}</div>}
        {cartScrollState.hasOverflow && (
          <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
            <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
              {cartScrollState.canScrollDown ? dictionary.moreItemsBelow : dictionary.endOfCart}
              {cartScrollState.canScrollDown && (
                <ChevronDown className="size-3.5 animate-bounce" aria-hidden="true" />
              )}
            </span>
            <div className="flex gap-1">
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                disabled={!cartScrollState.canScrollUp}
                aria-label={dictionary.scrollCartUp}
                title={dictionary.scrollCartUp}
                onClick={() => scrollCart('up')}
              >
                <ChevronUp />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                disabled={!cartScrollState.canScrollDown}
                aria-label={dictionary.scrollCartDown}
                title={dictionary.scrollCartDown}
                onClick={() => scrollCart('down')}
              >
                <ChevronDown />
              </Button>
            </div>
          </div>
        )}
        <div
          ref={cartScrollContainer}
          className="cart-scroll-area min-h-0 flex-1 divide-y overflow-y-auto max-lg:max-h-[36vh]"
          onScroll={(event) => syncCartScrollState(event.currentTarget)}
        >
          {cart.map((item, index) => {
            const line = calculated[index]
            const cost = cartCosts[index]
            const unitCost = cost && { ...cost, amountMinor: Math.round(cost.amountMinor * 1_000 / item.quantityMilliunits) }
            const tracked = Boolean(item.productId && item.stockUnitKey)
            const restockProduct = tracked ? products.find(({ id }) => id === item.productId) : undefined
            const buyingEstimate = item.productId && item.stockUnitKey
              ? buyingEstimates?.[item.productId]?.[item.stockUnitKey]
              : undefined
            const showBuyingEstimate = tracked && buyingEstimates && !stockPreview.added.has(item.productId ?? '')
            const vat = market.taxMode === 'saudiVat'
            const priceLabel = stockCosts ? sellingPriceLabel(dictionary, vat, item.priceIncludesVat && line.vatRateBps > 0) : dictionary.price
            const unitName = item.stockUnitKey === pieceDefinition.id ? dictionary.stock.piece : item.stockUnitName
            return (
              <div
                key={item.key}
                ref={(element) => {
                  if (element) cartItemElements.current.set(item.key, element)
                  else cartItemElements.current.delete(item.key)
                }}
                tabIndex={-1}
                className={`space-y-2 p-3 outline-none transition-colors duration-500 ${
                  highlightedItemKey === item.key
                    ? 'bg-emerald-100 ring-2 ring-inset ring-emerald-500 dark:bg-accent dark:ring-ring'
                    : 'bg-emerald-50/70 dark:bg-card'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <CheckoutProductNames english={item.descriptionEnglish} secondary={itemSecondaryName(item, secondaryLanguage)}
                      language={secondaryLanguage} className="text-sm" />
                    {item.stockUnitName && <p className="text-xs text-muted-foreground">
                      {stockUnitLabel(item.stockUnitName, item.piecesPerUnit ?? 1, dictionary.stock.pieces)}
                    </p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {restockProduct?.trackStock && stockUnits(restockProduct).some(({ buy }) => buy) && (
                      <CheckoutQuickRestock dictionary={dictionary} market={market} people={people} today={saleToday}
                        productId={restockProduct.id} preferredUnitKey={item.stockUnitKey}
                        returnPath={historical ? '/historical-sales' : '/checkout'}
                        requestedPieces={requestedStock.get(restockProduct.id) ?? 0} disabled={!settingsReady || pending} />
                    )}
                    <Button
                      aria-label={dictionary.remove}
                      size="icon-sm"
                      variant="ghost"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20"
                      onClick={() => removeItem(item.key)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
                {stockCosts && (
                  <div className="space-y-1 text-xs tabular-nums">
                    {showBuyingEstimate
                      ? <CheckoutBuyingPrice inline estimate={buyingEstimate} dictionary={dictionary} market={market} moneyLocale={moneyLocale} />
                      : <CheckoutCostValue inline asBuying cost={unitCost} dictionary={dictionary} market={market} moneyLocale={moneyLocale} />}
                    {cost && line.netMinor < cost.amountMinor && (
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        {showBuyingEstimate && (
                          <CheckoutCostValue inline cost={unitCost} dictionary={dictionary} market={market} moneyLocale={moneyLocale} />
                        )}
                        <span className="ml-auto font-medium text-amber-800 dark:text-amber-300">{dictionary.stock.belowCost}</span>
                      </div>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-[1fr_auto] items-end gap-3">
                  <div>
                    <Label className="text-xs leading-snug" htmlFor={`price-${item.key}`}>
                      {unitName ? stockPricePerUnit(priceLabel, unitName, dictionary) : `${priceLabel} · ${dictionary.checkoutPerUnit}`} ({market.currencyCode})
                    </Label>
                    <Input
                      id={`price-${item.key}`}
                      className="mt-1"
                      inputMode="decimal"
                      value={priceInputs[item.key] ?? minorToDecimal(item.unitPriceMinor, market)}
                      onChange={(event) => {
                        const value = event.target.value
                        setPriceInputs((current) => ({ ...current, [item.key]: value }))
                        const parseable = /^\d+\.$/.test(value.trim()) ? `${value.trim()}0` : value
                        const minor = decimalToMinor(parseable, market)
                        if (minor !== null) updateItem(item.key, { unitPriceMinor: minor })
                      }}
                      onBlur={(event) => {
                        const parseable = /^\d+\.$/.test(event.target.value.trim())
                          ? `${event.target.value.trim()}0`
                          : event.target.value
                        const minor = decimalToMinor(parseable, market)
                        if (minor !== null) updateItem(item.key, { unitPriceMinor: minor })
                        setPriceInputs((current) => {
                          const next = { ...current }
                          delete next[item.key]
                          return next
                        })
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      aria-label="Decrease quantity"
                      size="icon-sm"
                      variant="outline"
                      className="text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                      onClick={() => updateQuantity(item.key, -1000)}
                    >
                      <Minus />
                    </Button>
                    <Input
                      aria-label={dictionary.quantity}
                      className="w-16 text-center"
                      inputMode={item.stockUnitKey ? 'numeric' : 'decimal'}
                      value={quantityInputs[item.key] ?? String(item.quantityMilliunits / 1000)}
                      onChange={(event) => {
                        const raw = event.target.value
                        if (!(item.stockUnitKey ? /^\d*$/ : /^\d*(?:\.\d{0,3})?$/).test(raw)) return
                        setQuantityInputs((current) => ({ ...current, [item.key]: raw }))
                        const value = Math.round(Number(raw) * 1000)
                        if (Number.isSafeInteger(value) && value > 0) {
                          updateItem(item.key, { quantityMilliunits: value })
                        }
                      }}
                      onBlur={() => {
                        setQuantityInputs((current) => {
                          const next = { ...current }
                          delete next[item.key]
                          return next
                        })
                      }}
                    />
                    <Button
                      aria-label="Increase quantity"
                      size="icon-sm"
                      variant="outline"
                      className="text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300"
                      onClick={() => updateQuantity(item.key, 1000)}
                    >
                      <Plus />
                    </Button>
                  </div>
                </div>
                <CheckoutLineTotals key={`${item.unitPriceMinor}:${item.quantityMilliunits}`} line={line}
                  adjusted={item.lineSubtotalMinor !== undefined} dictionary={dictionary} market={market} locale={moneyLocale}
                  onChange={(subtotal) => updateItem(item.key, {
                    lineSubtotalMinor: subtotal === calculateLine(item).netMinor ? undefined : subtotal,
                  })} />
              </div>
            )
          })}
          {cart.length === 0 && (
            <p className="p-8 text-center text-sm text-muted-foreground">{dictionary.emptyCart}</p>
          )}
        </div>

        <div className="shrink-0 space-y-3 border-t-2 bg-muted/50 p-3">
          <div className="space-y-1 text-sm tabular-nums">
            {market.taxMode === 'saudiVat' && <div className="flex justify-between">
              <span className="text-muted-foreground">{dictionary.subtotal}</span>
              <span>{formatMoney(totals.subtotalMinor, market, moneyLocale)}</span>
            </div>}
            {market.taxMode === 'saudiVat' && <div className="flex justify-between">
              <span className="text-muted-foreground">{dictionary.vat}</span>
              <span>{formatMoney(totals.vatMinor, market, moneyLocale)}</span>
            </div>}
            <Separator />
            <div className="flex justify-between text-base font-semibold">
              <span>{dictionary.total}</span>
              <span>{formatMoney(totals.totalMinor, market, moneyLocale)}</span>
            </div>
          </div>

          {!historical && invoiceType === 'standard' && (
            <div className="grid gap-2 rounded-md bg-violet-100/60 p-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 dark:bg-violet-950/30">
              <Input
                className="bg-card"
                placeholder={dictionary.buyerName}
                value={buyer.name || ''}
                onChange={(event) => setBuyer({ ...buyer, name: event.target.value })}
              />
              <Input
                className="bg-card"
                placeholder={dictionary.buyerVat}
                inputMode="numeric"
                value={buyer.vatNumber || ''}
                onChange={(event) => setBuyer({ ...buyer, vatNumber: event.target.value })}
              />
              <Textarea
                className="bg-card sm:col-span-2 lg:col-span-1 xl:col-span-2"
                placeholder={dictionary.buyerAddress}
                rows={2}
                value={buyer.address || ''}
                onChange={(event) => setBuyer({ ...buyer, address: event.target.value })}
              />
              <Input
                className="bg-card sm:col-span-2 lg:col-span-1 xl:col-span-2"
                placeholder={dictionary.buyerIdentification}
                value={buyer.identification || ''}
                onChange={(event) => setBuyer({ ...buyer, identification: event.target.value })}
              />
            </div>
          )}

          {historical && (
            <div className="grid gap-3 rounded-md bg-muted/60 p-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="historical-sale-date">
                  {dictionary.originalSaleDate} <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="historical-sale-date"
                  type="date"
                  max={defaultSaleDate}
                  required
                  value={saleDate}
                  onChange={(event) => updateHistoricalSaleDate(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="historical-paper-reference">
                  {dictionary.paperReference}
                </Label>
                <Input
                  id="historical-paper-reference"
                  maxLength={80}
                  placeholder={dictionary.paperReferencePlaceholder}
                  value={externalReference}
                  onChange={(event) => setExternalReference(event.target.value)}
                />
              </div>
            </div>
          )}

          <EmployeeSelector
            dictionary={dictionary}
            employees={employees}
            onValueChange={setEmployeeId}
            value={employeeId}
          />

          {!historical && !replacement && <CheckoutPurchaseDialog cart={cart} products={products} requestedPieces={requestedStock}
            dictionary={dictionary} market={market} locale={moneyLocale} people={people} today={saleToday}
            purchase={purchase} disabled={!settingsReady || pending} onChange={(draft) => { setPurchaseDraft(draft); setError('') }} />}
          {invalidPurchase && <p role="alert" className="text-sm text-destructive">{dictionary.stock.purchaseNoLongerMatches}</p>}

          {!settingsReady && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
              Complete{' '}
              <Link href="/business" className="font-medium underline">
                {dictionary.businessInformation}
              </Link>{' '}
              before finalizing.
            </p>
          )}
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          {historicalSuccess && (
            <p
              className="rounded-md bg-emerald-100 p-3 text-sm font-medium text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              role="status"
            >
              {dictionary.historicalSaleRecorded}
            </p>
          )}
          <Button
            className="h-11 w-full bg-emerald-600 text-base text-white shadow-sm hover:bg-emerald-700 focus-visible:ring-emerald-600 dark:bg-emerald-500 dark:text-emerald-950 dark:hover:bg-emerald-400"
            disabled={
              !settingsReady ||
              cart.length === 0 ||
              pending ||
              invalidPurchase ||
              (historical && !saleDate)
            }
            onClick={() => {
              setError('')
              setHistoricalSuccess(false)
              setSaleConfirmationOpen(true)
            }}
          >
            {pending
              ? historical
                ? dictionary.recordingPastSale
                : dictionary.finalizing
              : historical
                ? dictionary.recordPastSale
                : dictionary.finalizeSale}
          </Button>
        </div>
      </aside>
      </div>

      <Dialog
        open={saleConfirmationOpen}
        onOpenChange={(open) => {
          if (!open && !pending) closeSaleConfirmation()
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {replacement ? dictionary.invoiceCredit.confirmReplacement
                : historical ? dictionary.confirmHistoricalSaleTitle : dictionary.confirmCheckoutSaleTitle}
            </DialogTitle>
            <DialogDescription>
              {(replacement ? dictionary.invoiceCredit.carryHelp : historical
                ? dictionary.confirmHistoricalSaleDescription.replace(
                    '{date}',
                    historicalDateLabel,
                  )
                : dictionary.confirmCheckoutSaleDescription
              ).replace('{amount}', formatMoney(totals.totalMinor, market, moneyLocale))}
            </DialogDescription>
          </DialogHeader>
          {purchase && <CheckoutPurchaseSummary purchase={purchase} dictionary={dictionary} market={market} locale={moneyLocale} />}
          {canAdjustTotal && <CheckoutTotalAdjustment dictionary={dictionary} market={market} locale={moneyLocale}
            originalMinor={originalSubtotalMinor} adjustedMinor={adjustedSubtotalMinor} totals={totals} value={adjustedSubtotal}
            disabled={pending} onChange={setAdjustedSubtotal} />}
          {replacement && <div className="space-y-2 rounded-lg bg-muted/60 p-3 text-sm">
            <p>{dictionary.invoiceCredit.carried} · <strong>{formatMoney(carried, market, moneyLocale)}</strong></p>
            <p>{dictionary.invoiceCredit.additional} · <strong>{formatMoney(remainder, market, moneyLocale)}</strong></p>
            {excess > 0 && <Label className="flex items-center gap-2">
              <Checkbox checked={refundNow} onCheckedChange={(checked) => setRefundNow(checked === true)} />
              {dictionary.invoiceCredit.now} · {formatMoney(excess, market, moneyLocale)}
            </Label>}
            <Label htmlFor="replacement-reason">{dictionary.invoiceCredit.reason}</Label>
            <Textarea id="replacement-reason" dir="rtl" maxLength={500} value={replacementReason} onChange={(event) => setReplacementReason(event.target.value)} />
          </div>}
          {showPaymentAccount && (
            <CashAccountSelector dictionary={dictionary} value={cashAccount} onChange={setCashAccount}
              bankPending={bankPending} onBankPending={replacement && !remainder ? undefined : setBankPending} />
          )}
          {historical && cart.some(({ stockUnitKey }) => stockUnitKey) && (
            <Label className="flex items-start gap-2">
              <Checkbox checked={deductHistoricalStock} onCheckedChange={(checked) => setDeductHistoricalStock(checked === true)} />
              <span>{dictionary.stock.deductHistorical}<span className="block text-xs text-muted-foreground">{dictionary.stock.deductHint}</span></span>
            </Label>
          )}
          <StockSaleWarning dictionary={dictionary} products={shortages} />
          {(!replacement || remainder > 0) && <SaleSettlementPanel
            cashAndBankOnly={!historical}
            dictionary={dictionary}
            idPrefix="checkout-settlement"
            market={market}
            paidAmountLabel={historical ? dictionary.paidOnSaleDateOptional : undefined}
            people={people}
            showOptionalPerson
            today={saleToday}
            totals={settlementTotals}
            value={settlement}
            onChange={setSettlement}
          />}
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="cancel"
              disabled={pending}
              onClick={closeSaleConfirmation}
            >
              {dictionary.cancel}
            </Button>
            <Button type="button" variant="success" disabled={pending || invalidAdjustedTotal} onClick={finalize}>
              {pending
                ? historical
                  ? dictionary.recordingPastSale
                  : dictionary.finalizing
                : historical
                  ? dictionary.recordPastSale
                  : replacement ? dictionary.invoiceCredit.confirmReplacement : dictionary.finalizeSale}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
