'use client'

import { toast } from '@/components/ui/sonner'
import {
  ChevronDown,
  ChevronUp,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'

import { finalizeInvoiceAction } from '@/actions/checkout'
import { recordHistoricalSaleAction } from '@/actions/historical-sales'
import { EmployeeSelector } from '@/components/employees/EmployeeSelector'
import { createSaleSettlementDraft, saleSettlementInput } from '@/components/money/SaleSettlementPanel'
import { CashAccountSelector } from '@/components/cash/CashAccountSelector'
import { StockSaleWarning } from '@/components/stock/StockSaleWarning'
import type { CashAccount } from '@/lib/cash'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ProductInternalInfoButton } from '@/components/products/ProductInternalInfoButton'
import { Checkbox } from '@/components/ui/checkbox'
import { ChoiceGroup } from '@/components/ui/choice-group'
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
import { cartStockSuggestions } from '@/lib/cart-stock'
import { estimateCartCosts, type CheckoutStockCosts } from '@/lib/checkout-cost'
import { previewCheckoutPurchase } from '@/lib/checkout-purchase-preview'
import type { Dictionary, Locale } from '@/lib/localization'
import { marketLocale, normalizedTranslations, type MarketProfile, type SecondaryLanguage } from '@/lib/market'
import { decimalToMinor, formatMoney, minorToDecimal } from '@/lib/money'
import {
  DEFAULT_INVOICE_ADDRESS,
  type BuyerInput,
  type EmployeeSummary,
  type ProductSummary,
} from '@/lib/pos-types'
import type { ProductBuyingEstimates } from '@/lib/product-pricing'
import { applyInvoiceSubtotal, calculateInvoiceTotals, calculateLine, maxAdjustedSubtotalMinor } from '@/lib/vat'
import { stockSalePiecesByProduct, stockShortages, stockUnits, type CheckoutPurchaseInput } from '@/lib/stock'
import { pieceDefinition, stockPricePerUnit, stockUnitLabel, type StockUnitDefinitionSummary } from '@/lib/stock-unit-definitions'
import type { MoneyPerson } from '@/payload-types'

import { updateCartItemPricing, type CartItem, type ReplacementDraft } from './checkout-cart'
import { CheckoutCustomProductDialog } from './CheckoutCustomProductDialog'
import type { ProductCategorySummary } from '@/lib/product-categories'
import { CheckoutLineTotals } from './CheckoutLineTotals'
import { CheckoutCatalog } from './CheckoutCatalog'
import { CheckoutProductNames } from './CheckoutProductNames'
import { HistoricalSaleHeader, HistoricalStockChoiceField, type HistoricalStockChoice } from './HistoricalSaleControls'
import { SaleDialogSections, SaleTotal } from './SaleDialogSections'
import { CheckoutPurchaseDialog, CheckoutPurchaseSummary } from './CheckoutPurchaseDialog'
import { CheckoutQuickRestock } from './CheckoutQuickRestock'
import { CheckoutTotalAdjustment } from './CheckoutTotalAdjustment'
import { CheckoutBuyingPrice, CheckoutCostValue, sellingPriceLabel } from './CheckoutUnitPrices'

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
  categories,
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
  categories: ProductCategorySummary[]
}) {
  const router = useRouter()
  const [historicalStock, setHistoricalStock] = useState<HistoricalStockChoice | null>(null)
  const [historicalAccount, setHistoricalAccount] = useState<CashAccount | null>(null)
  const [cart, setCart] = useState<CartItem[]>(replacement?.cart ?? [])
  const [purchaseDraft, setPurchaseDraft] = useState<CheckoutPurchaseInput | null>(null)
  const [restockedIds, setRestockedIds] = useState<string[]>([])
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

  const historical = saleMode === 'historical'
  const purchase = historical || replacement ? null : purchaseDraft
  const unadjustedLines = cart.map((item) => calculateLine(item, item.lineSubtotalMinor))
  const originalSubtotalMinor = unadjustedLines.reduce((sum, item) => sum + item.netMinor, 0)
  const canAdjustTotal = originalSubtotalMinor > 0
  const parsedSubtotal = canAdjustTotal && adjustedSubtotal !== null ? decimalToMinor(adjustedSubtotal, market) : null
  const adjustedSubtotalMinor = parsedSubtotal !== null && parsedSubtotal <= maxAdjustedSubtotalMinor ? parsedSubtotal : null
  const invalidAdjustedTotal = canAdjustTotal && adjustedSubtotal !== null && adjustedSubtotalMinor === null
  const calculated = applyInvoiceSubtotal(unadjustedLines, adjustedSubtotalMinor ?? undefined)
  const deductFromStock = !historical || historicalStock === 'deduct'
  const requestedStock = stockSalePiecesByProduct(cart)
  const stockPreview = previewCheckoutPurchase(products, stockCosts, requestedStock, purchase)
  const cartPurchases = useMemo(() => replacement ? [] : cartStockSuggestions(products, cart, 'purchase'),
    [replacement, products, cart])
  const restockIds = [...new Set(cartPurchases.map(({ productId }) => productId))]
    .filter((id) => !stockPreview.added.has(id))
  const purchaseSuggestions = cartPurchases.filter(({ productId }) => !restockedIds.includes(productId))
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
  const needsHistoricalPayment = historical && !settlement.enabled && totals.totalMinor > 0
  const missingHistoricalChoice = historical && (!historicalStock || (needsHistoricalPayment && !historicalAccount))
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
    if (restockedIds.includes(product.id) && !cart.some((item) => item.productId === product.id)) {
      setRestockedIds((current) => current.filter((id) => id !== product.id))
    }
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
          internalInfo: product.internalInfo,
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

  function onRestocked(ids: string[]) {
    setRestockedIds((current) => [...new Set([...current, ...ids])])
    setError('')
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
    setHistoricalStock(null)
    setHistoricalAccount(null)
    setSaleConfirmationOpen(false)
    setAdjustedSubtotal(null)
  }

  function finalize() {
    if (invalidAdjustedTotal || invalidPurchase || missingHistoricalChoice) return
    const parsedSettlement = saleSettlementInput(replacement && !remainder ? { ...settlement, enabled: false } : settlement, settlementTotals, market, dictionary)
    if (parsedSettlement.error) {
      setError(parsedSettlement.error)
      return
    }
    setError('')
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
            cashAccount: needsHistoricalPayment ? historicalAccount ?? undefined : undefined,
            deductHistoricalStock: historicalStock === 'deduct',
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
        setRestockedIds([])
        setPriceInputs({})
        setQuantityInputs({})
        setExternalReference('')
        setIdempotencyKey(crypto.randomUUID())
        setSettlement(createSaleSettlementDraft(saleDate))
        closeSaleConfirmation()
        toast.success(dictionary.historicalSaleRecorded)
        return
      }
      toast.success(dictionary.notifications.invoiceCreated)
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
      <CheckoutCatalog buyingEstimates={buyingEstimates} dictionary={dictionary} market={market} moneyLocale={moneyLocale}
        onAdd={addProduct} products={products} categories={categories} secondaryLanguage={secondaryLanguage}>
        <CheckoutCustomProductDialog
          autoTranslateProducts={autoTranslateProducts}
          defaultPriceIncludesVat={defaultPriceIncludesVat}
          dictionary={dictionary}
          market={market}
          secondaryLanguage={secondaryLanguage}
          onAddCustom={addCustom}
          onAddProduct={addProduct}
          stockUnitDefinitions={stockUnitDefinitions}
          categories={categories}
        />
      </CheckoutCatalog>

      <aside className="flex min-h-0 flex-col overflow-clip rounded-lg border bg-card lg:sticky lg:top-20 lg:h-full lg:self-start">
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted p-3 sm:sticky sm:top-14 sm:z-20 lg:top-0">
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
          <HistoricalSaleHeader dictionary={dictionary} date={saleDate} today={saleToday}
            saudi={market.taxMode === 'saudiVat'} onDateChange={updateHistoricalSaleDate} />
        ) : market.taxMode === 'saudiVat' ? <div className="border-b bg-card p-2">
          <ChoiceGroup label={dictionary.invoiceType} value={invoiceType} onChange={setInvoiceType}
            options={[
              { value: 'simplified', label: dictionary.simplifiedInvoice },
              { value: 'standard', label: dictionary.standardInvoice },
            ]} />
        </div> : <div className="border-b bg-card p-3 text-sm font-medium">{dictionary.salesInvoice}</div>}
        {(cartPurchases.length > 0 || purchase) && (
          <div className="space-y-2 border-b p-3">
            <div className="flex flex-wrap items-center gap-2">
              {restockIds.length > 0 && (
                <CheckoutQuickRestock dictionary={dictionary} market={market} people={people} today={saleToday}
                  request={{ cart, productIds: restockIds }} onRestocked={onRestocked}
                  returnPath={historical ? '/historical-sales' : '/checkout'} disabled={!settingsReady || pending} />
              )}
              {!historical && !replacement && (
                <CheckoutPurchaseDialog suggestions={purchaseSuggestions} products={products} requestedPieces={requestedStock}
                  dictionary={dictionary} market={market} locale={moneyLocale} people={people} today={saleToday}
                  purchase={purchase} disabled={!settingsReady || pending} onChange={(draft) => { setPurchaseDraft(draft); setError('') }} />
              )}
            </div>
            {purchase && <p className="text-xs text-muted-foreground">{dictionary.stock.restockConflict}</p>}
            {!historical && purchaseSuggestions.length < cartPurchases.length && (
              <p className="text-xs text-muted-foreground">{dictionary.stock.alreadyRestocked}</p>
            )}
            {invalidPurchase && <p role="alert" className="text-sm text-destructive">{dictionary.stock.purchaseNoLongerMatches}</p>}
          </div>
        )}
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
            const product = item.productId ? products.find(({ id }) => id === item.productId) : undefined
            const restockProduct = tracked ? product : undefined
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
                    <CheckoutProductNames english={item.descriptionEnglish} language="none" className="text-sm" />
                    {item.stockUnitName && <p className="text-xs text-muted-foreground">
                      {stockUnitLabel(item.stockUnitName, item.piecesPerUnit ?? 1, dictionary.stock.pieces)}
                    </p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <ProductInternalInfoButton dictionary={dictionary} name={item.descriptionEnglish}
                      info={product ? product.internalInfo : item.internalInfo} />
                    {restockProduct?.trackStock && !stockPreview.added.has(restockProduct.id) && stockUnits(restockProduct).some(({ buy }) => buy) && (
                      <CheckoutQuickRestock dictionary={dictionary} market={market} people={people} today={saleToday}
                        request={{ productId: restockProduct.id, preferredUnitKey: item.stockUnitKey,
                          requestedPieces: requestedStock.get(restockProduct.id) ?? 0 }} onRestocked={onRestocked}
                        returnPath={historical ? '/historical-sales' : '/checkout'}
                        disabled={!settingsReady || pending} />
                    )}
                    <Button
                      aria-label={dictionary.remove}
                      size="icon"
                      variant="destructive-subtle"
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
                        <span className="ml-auto font-medium text-warning-text">{dictionary.stock.belowCost}</span>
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
                      type="button"
                      aria-label={dictionary.decreaseQuantity}
                      size="icon"
                      variant="ghost"
                      className="bg-destructive-muted text-destructive hover:bg-destructive hover:text-destructive-foreground dark:hover:bg-destructive"
                      onClick={() => updateQuantity(item.key, -1000)}
                    >
                      <Minus aria-hidden="true" />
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
                      type="button"
                      aria-label={dictionary.increaseQuantity}
                      size="icon"
                      variant="ghost"
                      className="bg-success-muted text-success-text hover:bg-success hover:text-success-foreground dark:hover:bg-success"
                      onClick={() => updateQuantity(item.key, 1000)}
                    >
                      <Plus aria-hidden="true" />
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

        <div className="shrink-0 space-y-3 border-t bg-muted/50 p-3">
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

          {historical && (
            <div className="space-y-1.5">
              <Label htmlFor="historical-paper-reference">{dictionary.paperReference}</Label>
              <Input id="historical-paper-reference" maxLength={80} placeholder={dictionary.paperReferencePlaceholder}
                value={externalReference} onChange={(event) => setExternalReference(event.target.value)} />
            </div>
          )}

          {!settingsReady && (
            <p className="rounded-lg bg-warning-muted p-3 text-sm text-warning-text">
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
          <Button
            variant="success"
            size="xl"
            className="w-full text-base"
            disabled={
              !settingsReady ||
              cart.length === 0 ||
              pending ||
              invalidPurchase ||
              (historical && (!saleDate || saleDate > saleToday))
            }
            onClick={() => {
              setError('')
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
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>
              {replacement ? dictionary.invoiceCredit.confirmReplacement
                : historical ? dictionary.confirmHistoricalSaleTitle : dictionary.confirmCheckoutSaleTitle}
            </DialogTitle>
            <DialogDescription>
              {replacement ? dictionary.invoiceCredit.carryHelp : historical
                ? dictionary.confirmHistoricalSaleDescription.replace('{date}', historicalDateLabel)
                : dictionary.confirmCheckoutSaleDescription}
            </DialogDescription>
          </DialogHeader>
          <SaleDialogSections
            dictionary={dictionary}
            details={<>
              <SaleTotal label={dictionary.total} amount={formatMoney(totals.totalMinor, market, moneyLocale)} />
              {purchase && <CheckoutPurchaseSummary purchase={purchase} dictionary={dictionary} market={market} locale={moneyLocale} />}
              {canAdjustTotal && <CheckoutTotalAdjustment dictionary={dictionary} market={market} locale={moneyLocale}
                originalMinor={originalSubtotalMinor} adjustedMinor={adjustedSubtotalMinor} totals={totals} value={adjustedSubtotal}
                disabled={pending} onChange={setAdjustedSubtotal} />}
              {replacement && <div className="space-y-2">
                <Label htmlFor="replacement-reason">{dictionary.invoiceCredit.reason}</Label>
                <Textarea id="replacement-reason" dir="rtl" maxLength={500} value={replacementReason} onChange={(event) => setReplacementReason(event.target.value)} />
              </div>}
              {historical && (
                <HistoricalStockChoiceField dictionary={dictionary} value={historicalStock} onChange={setHistoricalStock}
                  hasStock={cart.some(({ stockUnitKey }) => Boolean(stockUnitKey))} disabled={pending} />
              )}
              <StockSaleWarning dictionary={dictionary} products={shortages} />
            </>}
            staff={<EmployeeSelector dictionary={dictionary} employees={employees}
              onValueChange={setEmployeeId} value={employeeId} />}
            customer={!historical && invoiceType === 'standard' && (
              <div className="grid gap-2 sm:grid-cols-2">
                <Input className="bg-card" aria-label={dictionary.buyerName} placeholder={dictionary.buyerName}
                  value={buyer.name || ''} onChange={(event) => setBuyer({ ...buyer, name: event.target.value })} />
                <Input className="bg-card" aria-label={dictionary.buyerVat} placeholder={dictionary.buyerVat} inputMode="numeric"
                  value={buyer.vatNumber || ''} onChange={(event) => setBuyer({ ...buyer, vatNumber: event.target.value })} />
                <Textarea className="bg-card sm:col-span-2" aria-label={dictionary.buyerAddress} placeholder={dictionary.buyerAddress}
                  rows={2} value={buyer.address || ''} onChange={(event) => setBuyer({ ...buyer, address: event.target.value })} />
                <Input className="bg-card sm:col-span-2" aria-label={dictionary.buyerIdentification} placeholder={dictionary.buyerIdentification}
                  value={buyer.identification || ''} onChange={(event) => setBuyer({ ...buyer, identification: event.target.value })} />
              </div>
            )}
            payment={<>
              {replacement && <div className="space-y-2">
                <p>{dictionary.invoiceCredit.carried} · <strong>{formatMoney(carried, market, moneyLocale)}</strong></p>
                <p>{dictionary.invoiceCredit.additional} · <strong>{formatMoney(remainder, market, moneyLocale)}</strong></p>
                {excess > 0 && <Label className="flex items-center gap-2">
                  <Checkbox checked={refundNow} onCheckedChange={(checked) => setRefundNow(checked === true)} />
                  {dictionary.invoiceCredit.now} · {formatMoney(excess, market, moneyLocale)}
                </Label>}
              </div>}
              {needsHistoricalPayment && (
                <>
                  <CashAccountSelector dictionary={dictionary} value={historicalAccount} onChange={setHistoricalAccount}
                    required disabled={pending} />
                  <p className="text-sm text-muted-foreground">{dictionary.pastSalePaymentHelp}</p>
                </>
              )}
              {showPaymentAccount && (
                <CashAccountSelector dictionary={dictionary} value={cashAccount} onChange={setCashAccount}
                  bankPending={bankPending} onBankPending={replacement && !remainder ? undefined : setBankPending} />
              )}
            </>}
            settlement={replacement && !remainder ? undefined : {
              cashAndBankOnly: !historical,
              idPrefix: 'checkout-settlement',
              market,
              paidAmountLabel: historical ? dictionary.paidOnSaleDateOptional : undefined,
              people,
              today: saleToday,
              totals: settlementTotals,
              value: settlement,
              onChange: setSettlement,
            }}
          />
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
            <Button type="button" variant="success" size="xl" disabled={pending || invalidAdjustedTotal || missingHistoricalChoice}
              aria-busy={pending} onClick={finalize}>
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
