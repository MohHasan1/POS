'use client'

import { Languages, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type SubmitEvent, useState, useTransition } from 'react'

import { createProductAction } from '@/actions/products'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NumberInput } from '@/components/ui/number-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { Dictionary } from '@/lib/localization'
import type { MarketProfile, SecondaryLanguage } from '@/lib/market'
import { decimalToMinor } from '@/lib/money'
import type { ProductSummary } from '@/lib/pos-types'
import { stockUnits } from '@/lib/stock'
import {
  ProductTranslationError,
  shouldAutoTranslateProductName,
  translateEnglishProductName,
} from '@/services/browser-translator'

import type { CartItem } from './checkout-cart'

export function CheckoutCustomProductDialog({
  defaultPriceIncludesVat,
  dictionary,
  market,
  secondaryLanguage,
  autoTranslateProducts,
  onAddCustom,
  onAddProduct,
}: {
  defaultPriceIncludesVat: boolean
  dictionary: Dictionary
  market: MarketProfile
  secondaryLanguage: SecondaryLanguage
  autoTranslateProducts: boolean
  onAddCustom: (item: CartItem) => void
  onAddProduct: (product: ProductSummary, unit: ReturnType<typeof stockUnits>[number], quantityMilliunits: number) => void
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [nameEnglish, setNameEnglish] = useState('')
  const [nameBangla, setNameBangla] = useState('')
  const [nameArabic, setNameArabic] = useState('')
  const [includesVat, setIncludesVat] = useState(defaultPriceIncludesVat)
  const [saveToCatalog, setSaveToCatalog] = useState(true)
  const [trackStock, setTrackStock] = useState(false)
  const stockItem = saveToCatalog && trackStock
  const [error, setError] = useState('')
  const [translationMessage, setTranslationMessage] = useState('')
  const [translationPending, setTranslationPending] = useState(false)
  const [pending, startTransition] = useTransition()

  function translationErrorMessage(translationError: unknown) {
    return translationError instanceof ProductTranslationError &&
      translationError.code === 'unavailable'
      ? dictionary.translationUnavailableMessage
      : dictionary.translationFailed
  }

  async function translateMissingNames(requireBangla: boolean): Promise<{
    translatedArabic: string
    translatedBangla: string
  } | null> {
    let translatedArabic = nameArabic.trim()
    let translatedBangla = nameBangla.trim()

    if (!nameEnglish.trim()) {
      setError(dictionary.translationEmptyEnglish)
      return null
    }

    const targetValue = secondaryLanguage === 'ar' ? translatedArabic : translatedBangla
    if (secondaryLanguage === 'none' || !shouldAutoTranslateProductName(targetValue)) {
      return { translatedArabic, translatedBangla }
    }

    setTranslationMessage('')
    setTranslationPending(true)

    try {
      if (secondaryLanguage === 'ar' && shouldAutoTranslateProductName(translatedArabic)) {
        setTranslationMessage(dictionary.translatingArabic)
        try {
          translatedArabic = await translateEnglishProductName(nameEnglish, 'ar', (loaded) => {
            setTranslationMessage(`${dictionary.translatingArabic} ${Math.round(loaded * 100)}%`)
          })
          setNameArabic(translatedArabic)
        } catch (translationError) {
          if (requireBangla) setError(translationErrorMessage(translationError))
          return { translatedArabic, translatedBangla }
        }
      }

      if (secondaryLanguage === 'bn' && shouldAutoTranslateProductName(translatedBangla)) {
        setTranslationMessage(dictionary.translatingBangla)
        try {
          translatedBangla = await translateEnglishProductName(nameEnglish, 'bn', (loaded) => {
            setTranslationMessage(`${dictionary.translatingBangla} ${Math.round(loaded * 100)}%`)
          })
          setNameBangla(translatedBangla)
        } catch (translationError) {
          if (requireBangla) {
            setError(translationErrorMessage(translationError))
            return { translatedArabic, translatedBangla }
          }
          translatedBangla = ''
        }
      }

      return { translatedArabic, translatedBangla }
    } finally {
      setTranslationPending(false)
      setTranslationMessage('')
    }
  }

  async function autoTranslate() {
    setError('')
    await translateMissingNames(true)
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    setError('')

    const priceMinor = decimalToMinor(String(formData.get('price') || ''), market)
    const quantity = Number(formData.get('quantity'))
    const quantityMilliunits = Math.round(quantity * 1000)
    if (priceMinor === null || !Number.isFinite(quantity) || quantityMilliunits < 1 || quantityMilliunits > 100_000_000) {
      setError(dictionary.checkoutInvalidPriceQuantity)
      return
    }
    if (stockItem && !Number.isInteger(quantity)) {
      setError(dictionary.checkoutWholeStockQuantity)
      return
    }

    const translatedNames = autoTranslateProducts
      ? await translateMissingNames(false)
      : { translatedArabic: nameArabic.trim(), translatedBangla: nameBangla.trim() }
    if (!translatedNames) return

    const base = {
      descriptionEnglish: nameEnglish.trim(),
      descriptionBangla: translatedNames.translatedBangla || undefined,
      descriptionArabic: translatedNames.translatedArabic || nameEnglish.trim(),
      translations: [
        ...(translatedNames.translatedArabic ? [{ language: 'ar', name: translatedNames.translatedArabic }] : []),
        ...(translatedNames.translatedBangla ? [{ language: 'bn', name: translatedNames.translatedBangla }] : []),
      ],
      unitPriceMinor: priceMinor,
      quantityMilliunits,
      vatCategory: market.taxMode === 'none' ? 'exempt' as const : String(formData.get('vatCategory')) as ProductSummary['vatCategory'],
      priceIncludesVat: market.taxMode === 'none' ? false : includesVat,
    }

    startTransition(async () => {
      if (saveToCatalog) {
        const result = await createProductAction({
          nameEnglish: base.descriptionEnglish,
          nameBangla: base.descriptionBangla || '',
          nameArabic: base.descriptionArabic,
          translations: base.translations,
          sku: String(formData.get('sku') || ''),
          priceMinor: base.unitPriceMinor,
          vatCategory: base.vatCategory,
          priceIncludesVat: base.priceIncludesVat,
          trackStock: stockItem,
          initialStockUnit: stockItem ? {
            name: String(formData.get('unitName') || ''),
            pieces: Number(formData.get('piecesPerUnit')),
          } : undefined,
        })
        if (!result.ok || !result.data) {
          setError(result.ok ? 'Unable to save the product.' : result.error)
          return
        }
        onAddProduct(result.data, stockUnits(result.data)[0], quantityMilliunits)
        router.refresh()
      } else {
        onAddCustom({ ...base, key: `custom:${crypto.randomUUID()}` })
      }
      setNameEnglish('')
      setNameBangla('')
      setNameArabic('')
      setIncludesVat(defaultPriceIncludesVat)
      setSaveToCatalog(true)
      setTrackStock(false)
      setOpen(false)
      setError('')
    })
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        {dictionary.addCustomProduct}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{dictionary.addCustomProduct}</DialogTitle>
            <DialogDescription>{dictionary.customItemNote}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="custom-name-en">
                    <span>
                      {dictionary.nameEnglish}{' '}
                      <span className="text-destructive" aria-hidden="true">
                        *
                      </span>
                    </span>
                  </Label>
                  {secondaryLanguage !== 'none' && <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={pending || translationPending}
                    onClick={autoTranslate}
                  >
                    <Languages aria-hidden="true" />
                    {dictionary.autoTranslate}
                  </Button>}
                </div>
                <Input
                  id="custom-name-en"
                  name="nameEnglish"
                  disabled={translationPending}
                  onChange={(event) => setNameEnglish(event.target.value)}
                  value={nameEnglish}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="custom-price">
                  <span>
                      {stockItem ? dictionary.checkoutUnitSellingPrice : dictionary.price} ({market.currencyCode}){' '}
                    <span className="text-destructive" aria-hidden="true">
                      *
                    </span>
                  </span>
                </Label>
                <Input id="custom-price" name="price" inputMode="decimal" required />
              </div>
              {secondaryLanguage === 'ar' && <div className="space-y-1.5">
                <Label htmlFor="custom-name-ar">{dictionary.nameArabic}</Label>
                <Input
                  id="custom-name-ar"
                  name="nameArabic"
                  dir="rtl"
                  disabled={translationPending}
                  onChange={(event) => setNameArabic(event.target.value)}
                  value={nameArabic}
                />
              </div>}
              {secondaryLanguage === 'bn' && <div className="space-y-1.5">
                <Label htmlFor="custom-name-bn">{dictionary.nameBangla}</Label>
                <Input
                  id="custom-name-bn"
                  name="nameBangla"
                  disabled={translationPending}
                  onChange={(event) => setNameBangla(event.target.value)}
                  value={nameBangla}
                />
              </div>}
              <div className="space-y-1.5">
                <Label htmlFor="custom-sku">{dictionary.sku}</Label>
                <Input id="custom-sku" name="sku" placeholder={saveToCatalog ? dictionary.skuAutoPlaceholder : undefined} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="custom-quantity">{dictionary.quantity}</Label>
                <NumberInput
                  id="custom-quantity"
                  name="quantity"
                  min={stockItem ? 1 : 0.001}
                  max={100_000}
                  step={stockItem ? 1 : 'any'}
                  smallStep={1}
                  largeStep={1}
                  locale="en"
                  format={{ maximumFractionDigits: 3, useGrouping: false }}
                  defaultValue={1}
                  incrementLabel={dictionary.increaseQuantity}
                  decrementLabel={dictionary.decreaseQuantity}
                  required
                />
              </div>
              {market.taxMode === 'saudiVat' && <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="custom-vat">{dictionary.vatCategory}</Label>
                <Select name="vatCategory" defaultValue="standard">
                  <SelectTrigger id="custom-vat" className="w-full bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="start">
                    <SelectItem value="standard">{dictionary.standardRated}</SelectItem>
                    <SelectItem value="zero">{dictionary.zeroRated}</SelectItem>
                    <SelectItem value="exempt">{dictionary.exempt}</SelectItem>
                  </SelectContent>
                </Select>
              </div>}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={saveToCatalog} onCheckedChange={setSaveToCatalog} />
              {dictionary.saveToCatalog}
            </label>
            {saveToCatalog && (
              <Label>
                <Checkbox checked={trackStock} onCheckedChange={setTrackStock} />
                {dictionary.stock.tracked}
              </Label>
            )}
            {stockItem && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Label className="grid gap-1.5">
                  {dictionary.stock.unitName}
                  <Input name="unitName" defaultValue={dictionary.stock.piece} maxLength={60} required />
                </Label>
                <Label className="grid gap-1.5">
                  {dictionary.stock.piecesPerUnit}
                  <Input name="piecesPerUnit" type="number" min={1} max={100_000} step={1} defaultValue={1} required />
                </Label>
              </div>
            )}
            {!saveToCatalog && market.taxMode === 'saudiVat' && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={includesVat} onCheckedChange={setIncludesVat} />
                {dictionary.priceIncludesVat}
              </label>
            )}
            {translationMessage && (
              <p className="text-sm text-muted-foreground" role="status">
                {translationMessage}
              </p>
            )}
            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            <DialogFooter className="mx-0 mb-0 px-0 pb-0">
              <Button type="button" variant="cancel" onClick={() => setOpen(false)}>
                {dictionary.cancel}
              </Button>
              <Button
                type="submit"
                variant="success"
                disabled={pending || translationPending}
              >
                {pending ? dictionary.saving : dictionary.addCustomProduct}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
